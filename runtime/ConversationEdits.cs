using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ModKit.Runtime;

/// <summary>What happened to one conversation edit, for the load report.</summary>
public class EditResult
{
    public string Id, Op, Conversation, Anchor;
    public bool Applied;
    /// <summary>Why it was not applied, in plain words (empty when applied).</summary>
    public string Reason = "";
    /// <summary>Other mods (loaded earlier) that edited the same line.</summary>
    public List<string> AlsoEditedBy = new();
    /// <summary>The flow nodes the edit added, and the expressions of its new conditions (checked in the game).</summary>
    public List<string> Nodes = new();
    public List<(string id, string expr)> Conditions = new();
    /// <summary>An added option: the lines (or other nodes) whose menus it joined.</summary>
    public List<string> Menus = new();
}

/// <summary>
/// Edits to the game's own conversations: data/_ConversationEdits.json, {"items": [edit, ...]}. Applied by the runtime
/// to the game's flow graph as it is when the game loads (after the mod's other files are merged, before the game parses
/// anything), so a game update never silently breaks a mod: every edit names its anchor node by Id with a fingerprint
/// of its type, speaker and text (<see cref="Fingerprint.Node(string, string, string, string, string)"/>), and an edit
/// whose anchor is gone or changed is not applied and is reported. From dialogue format 11 a line's fingerprint includes
/// its stage directions; a fingerprint of the older form (without them) is still accepted (Fingerprint.NodeFits).
///
/// An edit: {"id": "unique, for the report", "op": ..., "conversation": "ConversationData NameInDatabase",
///   "anchor": "0x…", "expect": "fingerprint", "pin": 0, "nodes": [new nodes], "entry": "0x…",
///   "to": {"id": "0x…", "expect": "fingerprint"}, "text": …, "menuText": …, "speaker": …}
/// Ops (what the writer asked for → how the graph changes):
///   insertAfter, addScene, addChanges: the anchor's output pin goes to "entry"; "$next" in the new nodes stands for
///       what followed the anchor before (or for "to" when given). An addScene's entry is a FlowFragment holding the
///       scene; its last nodes leave the fragment through its own output pin.
///   redirect: the anchor's output pin goes to "to" (or to "entry", a new condition that picks "$to" or "$next").
///   addOption: the anchor is an option; "entry" joins every menu that lists it (each nearest node above it that is
///       not a condition: an option two lines lead to is in two menus, one on each path), after their other options. "$next" is what follows the anchor option (or "to"). With "after": true
///       the anchor is the line the menu follows (its pin lists the options), and "also": [{"id", "expect"}] names more
///       such lines whose menus get the same option; there is no "$next" then (use "to", "links" or an end).
///   Any op: "links": [{"id", "expect"}] are lines of the game beside the anchor that the new nodes link to by id.
///   gate, hide, replaceText with a rule: every link to the anchor (and a jump's target, and its start flag) goes to
///       "entry" instead; "$anchor" in the new nodes stands for the anchor, "$next" for what followed it.
///   replaceText without nodes: the anchor's Text (and "menuText", "speaker" when given) change in place.
///   setCode with "field": "StageDirections" (Story Kit 0.3.0): the anchor is a line; its stage directions (the calls
///       the game runs when it shows: who joins and leaves, music, sounds, achievements) change in place: "mode" "set"
///       (the default; "" leaves none), "append", or "remove" (the one call "expression" names). See SetStage.
///   setCode (Story Kit 0.3.0): the anchor is an instruction or a condition of the game; its Expression changes in place:
///       "mode" "set" (the default) replaces it with "expression" ("" for an instruction: it does nothing any more; "true"
///       for a condition: it always holds), "append" adds "expression" after an instruction's own, "and" / "or" combine a
///       condition's rule with "expression" (both must hold / either holds). With "only" (a rule), the change holds only
///       while that rule does: the runtime writes the game's own code and the mod's side by side behind it.
///   relink (Story Kit 0.3.0): changes where the anchor leads. A jump: "from" (its target now) and "to" (any node of the
///       same conversation) give its new target. Any other node: on output pin "pin", the link to "from" goes to "to"
///       instead; with only "to" a link is added; with only "from" that link is removed (a pin left with no link at all
///       is refused, except a condition's: the flow then has nowhere to go). "to" is beside the anchor, like a redirect's.
///       With "only" (a rule) and "entry" (the id of a new condition), the change holds only while the rule does: the
///       condition takes the link's place and leads to "to" where the rule holds, to "from" where it doesn't. A link
///       added or removed this way must be an answer in a menu (where the rule fails, the condition leads nowhere: the
///       answer isn't offered); a jump's new target, only beside its old one.
///   move (Story Kit 0.7.0): the anchor plays somewhere else in its conversation: "place" "after" (the default) the node
///       "to" names, on its output "pin", or "before" it. An answer goes beside another answer, into its menus, and keeps
///       what follows it. With "only" (a rule), a line is there only while the rule holds. "ids" are three ids for nodes
///       it may add. See Move.
/// New nodes are flow records with "$type" (FlowDialogueFragment, FlowCondition, FlowInstruction, FlowHub, FlowFragment,
/// FlowJump: its "Target" is a node of the same conversation, in any part of it);
/// a missing Parent (or "$parent") is the anchor's container. "$copyOf": "$anchor" starts a node as a copy of the
/// anchor. Speaker "$player" is the story's player character, "$action" its player character for actions (italic). "$option": true marks the new option of an addOption.
/// Links never cross containers in the game's graph, so every new node lives beside the anchor (or in a new scene).
/// Edits from several mods apply in load order; a later edit to the same line sees the earlier ones.
/// </summary>
public static class ConversationEdits
{
    public const string FileName = "_ConversationEdits";
    static readonly string[] Ops = { "insertAfter", "addScene", "addChanges", "redirect", "addOption", "gate", "hide", "replaceText", "setCode", "relink", "move" };
    /// <summary>A node file the game reads when it is there but ships none of, before the first node goes in.</summary>
    internal static readonly byte[] NoItems = Encoding.UTF8.GetBytes("{\"items\":[]}");
    static readonly string[] NewTypes = { "FlowDialogueFragment", "FlowCondition", "FlowInstruction", "FlowHub", "FlowFragment", "FlowJump", "FlowRoll" };

    /// <summary>Shared by every mod of one load: which mods edited which nodes, for the report.</summary>
    public sealed class Shared
    {
        public readonly Dictionary<string, List<string>> EditedBy = new(StringComparer.Ordinal);
        /// <summary>Nodes whose text a mod replaced: the first mod that did, and the node's fingerprint before (so a
        /// later edit of the same mod still fits, and one of a later mod can name who changed it).</summary>
        public readonly Dictionary<string, (string mod, string before, string beforeOld)> TextChangedBy = new(StringComparer.Ordinal);

        /// <summary>Notes that <paramref name="mod"/> is about to change node <paramref name="id"/> in place (the first
        /// mod to do so is kept), with its fingerprints before the change (both forms, see Fingerprint.NodeFits).</summary>
        public void Changing(string id, string mod, string type, JsonObject node) =>
            TextChangedBy.TryAdd(id, (mod, Fingerprint.Node(type, node), Fingerprint.NodeBefore11(type, node)));
    }

    /// <summary>Applies one mod's edits. Throws only when the file itself is unusable; each edit that cannot be applied
    /// is skipped and described in <paramref name="rec"/>.</summary>
    public static void Apply(IDatabaseTexts db, JsonElement root, MergeRecord rec, Shared shared, Action<string, byte[]> setFile)
    {
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
            throw new FormatException("the file must be {\"items\": [edits]}");
        rec.Edits = new List<EditResult>();
        if (items.GetArrayLength() == 0) return;
        var store = new FlowStore(db);
        var world = new World(db, store);
        int n = 0;
        foreach (var e in items.EnumerateArray())
        {
            n++;
            var r = new EditResult { Id = Str(e, "id") ?? $"edit {n}", Op = Str(e, "op") ?? "", Conversation = Str(e, "conversation") ?? "", Anchor = Str(e, "anchor") ?? "" };
            rec.Edits.Add(r);
            rec.Items.Add(MergeRecord.Kept(e)); rec.ItemKeys.Add(("id", r.Id));
            var mark = store.Mark();
            try
            {
                if (e.ValueKind != JsonValueKind.Object) throw new EditFailed("it is not an object");
                One(e, r, store, world, rec.ModId, shared);
                r.Applied = true;
                foreach (var m in shared.EditedBy.TryGetValue(r.Anchor, out var l) ? l : new()) if (m != rec.ModId && !r.AlsoEditedBy.Contains(m)) r.AlsoEditedBy.Add(m);
                (shared.EditedBy.TryGetValue(r.Anchor, out var list) ? list : shared.EditedBy[r.Anchor] = new()).Add(rec.ModId);
                rec.Placed.Add($"{r.Id}: {r.Op} in {r.Conversation} at {r.Anchor}"
                    + (r.Menus.Count > 0 ? $", in the menu{(r.Menus.Count > 1 ? "s" : "")} after {string.Join(", ", r.Menus)}" : "")
                    + (r.AlsoEditedBy.Count > 0 ? $" (also edited by {string.Join(", ", r.AlsoEditedBy)})" : ""));
            }
            catch (EditFailed f)
            {
                store.Rollback(mark);
                r.Menus.Clear();
                r.Reason = f.Message;
                rec.NotPlaced.Add($"{r.Id}: {r.Op} in {(r.Conversation.Length > 0 ? r.Conversation : "?")} not applied: {f.Message}");
            }
            catch (Exception x)
            {
                store.Rollback(mark);
                r.Menus.Clear();
                r.Reason = "the runtime could not apply it: " + x.Message;
                rec.NotPlaced.Add($"{r.Id}: {r.Op} not applied: {r.Reason}");
            }
        }
        store.Commit(setFile);
    }

    sealed class EditFailed : Exception { public EditFailed(string m) : base(m) { } }

    static void One(JsonElement e, EditResult r, FlowStore store, World world, string modId, Shared shared)
    {
        if (!Ops.Contains(r.Op)) throw new EditFailed($"\"{r.Op}\" is not an edit the runtime knows ({string.Join(", ", Ops)})");
        if (r.Conversation.Length == 0) throw new EditFailed("it names no conversation");
        var conv = world.Conversation(r.Conversation) ?? throw new EditFailed($"the game has no conversation '{r.Conversation}'");
        if (conv.root == null) throw new EditFailed($"the dialogue of '{r.Conversation}' ('{conv.dialogue}') is not in the game");
        var anchor = r.Anchor.Length > 0 ? store.Get(r.Anchor) : null;
        if (anchor == null) throw new EditFailed($"the line it edits ({(r.Anchor.Length > 0 ? r.Anchor : "no anchor given")}) is not in the game any more");
        if (!store.IsInside(r.Anchor, conv.root)) throw new EditFailed($"the line it edits ({r.Anchor}) is no longer part of '{r.Conversation}'");
        Expect(store, r.Anchor, Str(e, "expect"), "line", shared, modId);
        var parent = Str(anchor, "Parent") ?? "";
        int pin = e.TryGetProperty("pin", out var pv) && pv.ValueKind == JsonValueKind.Number && pv.TryGetInt32(out var pi) ? pi : 0;

        // The target of "to", if any: beside the anchor and unchanged.
        string to = null;
        if (e.TryGetProperty("to", out var toEl) && toEl.ValueKind == JsonValueKind.Object)
        {
            to = Str(toEl, "id");
            if (to == null || store.Get(to) == null) throw new EditFailed($"the line it continues to ({to ?? "none"}) is not in the game any more");
            // A jump goes anywhere in the conversation, and a line moves anywhere in it.
            bool jump = r.Op == "relink" && store.TypeOf(r.Anchor) == "FlowJump", move = r.Op == "move";
            if (jump || move ? !store.IsInside(to, conv.root) : (Str(store.Get(to), "Parent") ?? "") != parent)
                throw new EditFailed(jump || move ? $"the {(jump ? "node it jumps to" : "line it moves to")} ({to}) is not part of '{r.Conversation}'" : $"the line it continues to ({to}) is not in the same part of the conversation as {r.Anchor}");
            Expect(store, to, Str(toEl, "expect"), move ? "line it moves to" : "line it continues to", shared, modId);
        }
        else if (r.Op == "redirect") throw new EditFailed("a redirect needs \"to\": the line to continue at");

        if (r.Op == "relink") { Relink(e, r, store, world, conv, anchor, parent, pin, to, shared, modId); return; }
        if (r.Op == "move") { Move(e, r, store, world, conv, parent, pin, to); return; }
        if (r.Op == "setCode") { SetCode(e, r, store, shared, modId); return; }

        // Lines of the game the new nodes link to ("links"), and the other menus an added option joins ("also"):
        // beside the anchor and unchanged, like "to".
        var links = Beside(e, "links", "line it links to", store, parent, shared, modId);
        var also = Beside(e, "also", "line whose menu it joins", store, parent, shared, modId);
        bool after = e.TryGetProperty("after", out var afv) && afv.ValueKind == JsonValueKind.True;
        if ((after || also.Count > 0) && r.Op != "addOption") throw new EditFailed("\"after\" and \"also\" belong to an added option");

        var created = NewNodes(e, r, store, world, conv, anchor, parent);
        var ids = new HashSet<string>(created.Select(c => Str(c.node, "Id")), StringComparer.Ordinal);
        string entry = Str(e, "entry");
        if (entry != null && !ids.Contains(entry) && !(r.Op == "redirect" && entry == to)) throw new EditFailed($"its entry {entry} is not one of its new nodes");
        if (entry == null && r.Op != "replaceText" && !(r.Op == "redirect" && created.Count == 0)) throw new EditFailed("it has no \"entry\" (the first new node)");
        if (r.Op == "addScene")
        {
            // The scene, or the rule it waits on ("only while"), a condition that leads to it.
            var first = created.FirstOrDefault(c => Str(c.node, "Id") == entry);
            var scenes = created.Where(c => c.type == "FlowFragment").Select(c => Str(c.node, "Id")).ToList();
            if (first.type != "FlowFragment" && !(first.type == "FlowCondition" && Pins(first.node).Take(1).Any(p => Ids(p as JsonObject).Any(scenes.Contains))))
                throw new EditFailed("a scene's entry must be its FlowFragment, or a condition that leads to it");
        }
        if (r.Op == "addOption" && !created.Any(c => c.node["$option"] is JsonValue ov && ov.TryGetValue<bool>(out var ob) && ob))
            throw new EditFailed("an added option needs one new line marked \"$option\": true");

        switch (r.Op)
        {
            case "insertAfter":
            case "addScene":
            case "addChanges":
            case "redirect":
            {
                if (store.TypeOf(r.Anchor) == "FlowJump") throw new EditFailed("lines can't be added after a jump");
                var pins = Pins(anchor);
                var orig = pin < pins.Count ? Ids(pins[pin] as JsonObject) : new List<string>();
                bool exit = Bool(anchor, "IsExitNode");
                // "to": the added lines name the line they continue at ("$to"), and "$next" is where the anchor went. Edits
                // an older editor exported write "$next" for that line and never "$to". On a last line, one of those that
                // begins with a rule keeps ending there: its "$next" may also be the way on while the rule doesn't hold.
                bool older = to != null && r.Op != "redirect" && !LinksTo(created, "$to")
                    && !(exit && created.FirstOrDefault(c => Str(c.node, "Id") == entry).type == "FlowCondition");
                var next = older ? new List<string> { to } : exit ? new List<string>() : orig;
                // Where the anchor went is linked no more when no new node goes on there.
                bool cut = older || !LinksTo(created, "$next");
                Fill(created, r.Anchor, next, to, exit && !older);
                // Everything is checked; now change the game's nodes.
                if (cut) store.PinStarts(parent);
                var a = store.Edit(r.Anchor);
                pins = Pins(a);
                while (pins.Count <= pin) pins.Add(new JsonObject { ["NextNodeIds"] = new JsonArray() });
                if (exit) a["IsExitNode"] = false;
                SetIds(pins[pin], new List<string> { r.Op == "redirect" && created.Count == 0 ? to : entry });
                break;
            }
            case "addOption":
            {
                // "after": the anchor is the line the menu follows; "also": more such lines, sharing the new option.
                if (after && store.TypeOf(r.Anchor) == "FlowJump") throw new EditFailed("an option can't be added after a jump");
                List<(string id, int pin)> menus = after ? new List<(string id, int pin)> { (r.Anchor, pin) }.Concat(also.Select(a => (a, 0))).ToList() : MenusOf(store, r.Anchor, parent);
                if (menus.Count == 0) throw new EditFailed("the option it is added beside is no longer in a menu");
                var next = to != null ? new List<string> { to } : after ? new List<string>() : Ids(Pins(anchor).FirstOrDefault() as JsonObject);
                Fill(created, r.Anchor, next, to, false);
                // The game orders a menu by canvas position (top to bottom, then left to right): put the new option last
                // (below the last option of every menu it joins).
                var options = menus.SelectMany(m => store.Gather(m.id, m.pin)).Distinct(StringComparer.Ordinal).ToList();
                var opt = created.First(c => c.node["$option"] is JsonValue ov && ov.TryGetValue<bool>(out var ob) && ob).node;
                if (options.Count > 0)
                {
                    var (x, y) = options.Select(store.PositionOf).OrderBy(p => p.y).ThenBy(p => p.x).Last();
                    opt["Position"] = new JsonObject { ["x"] = x, ["y"] = y + 1 };
                }
                foreach (var (m, mpin) in menus)
                {
                    if (!r.Menus.Contains(m)) r.Menus.Add(m);
                    var mp = Pins(store.Edit(m));
                    while (mp.Count <= mpin) mp.Add(new JsonObject { ["NextNodeIds"] = new JsonArray() });
                    var list = Ids(mp[mpin] as JsonObject);
                    if (!list.Contains(entry)) { list.Add(entry); SetIds(mp[mpin], list); }
                }
                break;
            }
            case "gate":
            case "hide":
            case "replaceText" when created.Count > 0:
            {
                var next = Ids(Pins(anchor).FirstOrDefault() as JsonObject);
                Fill(created, r.Anchor, next, to, false);
                store.Relink(r.Anchor, entry, parent, created.First(c => Str(c.node, "Id") == entry).node);
                break;
            }
            case "replaceText":
            {
                if (store.TypeOf(r.Anchor) != "FlowDialogueFragment") throw new EditFailed("only a line's text can be replaced");
                var text = Str(e, "text");
                if (text == null && Str(e, "menuText") == null) throw new EditFailed("a replaceText needs \"text\" or \"menuText\" (or new nodes and a rule)");
                var speaker = Str(e, "speaker") is string sp ? world.Speaker(sp, conv, "the replaced line") : null;
                var a = store.Edit(r.Anchor);
                shared.Changing(r.Anchor, modId, store.TypeOf(r.Anchor), a);
                if (text != null) a["Text"] = text;
                if (Str(e, "menuText") is string mt) a["MenuText"] = mt;
                if (speaker != null) a["Speaker"] = speaker;
                break;
            }
        }
        foreach (var (type, node) in created)
        {
            foreach (var k in node.Select(p => p.Key).Where(k => k.StartsWith("$", StringComparison.Ordinal)).ToList()) node.Remove(k);
            store.Add(type, node);
            var id = Str(node, "Id");
            r.Nodes.Add(id);
            if (type == "FlowCondition") r.Conditions.Add((id, Str(node, "Expression") ?? ""));
        }
    }

    /// <summary>setCode: an instruction's or a condition's Lua changes in place.</summary>
    static void SetCode(JsonElement e, EditResult r, FlowStore store, Shared shared, string modId)
    {
        var type = store.TypeOf(r.Anchor);
        var field = Str(e, "field") ?? "Expression";
        if (field == "StageDirections") { SetStage(e, r, store, shared, modId, type); return; }
        if (field != "Expression") throw new EditFailed($"\"{field}\" is not code the runtime can change (Expression, StageDirections)");
        bool cond = type == "FlowCondition";
        if (!cond && type != "FlowInstruction") throw new EditFailed("only an instruction's changes or a condition's rule can be changed this way");
        var mode = Str(e, "mode") ?? "set";
        var add = Str(e, "expression") ?? throw new EditFailed("a setCode needs \"expression\"");
        if (mode is not ("set" or "append" or "and" or "or")) throw new EditFailed($"\"{mode}\" is not a way to change code the runtime knows (set, append, and, or)");
        if (cond ? mode == "append" : mode is "and" or "or") throw new EditFailed(cond ? "a condition's rule can be set, or combined with \"and\" or \"or\"" : "an instruction's changes can be set, or added to with \"append\"");
        if (cond && add.Trim().Length == 0) throw new EditFailed("a condition needs a rule (\"true\" for one that always holds)");
        var a = store.Edit(r.Anchor);
        shared.Changing(r.Anchor, modId, type, a);
        var old = Str(a, "Expression") ?? "";
        a["Expression"] = Combine(cond, mode, old, add, (Str(e, "only") ?? "").Trim());
        if (cond) r.Conditions.Add((r.Anchor, Str(a, "Expression")));
    }

    /// <summary>setCode on a line's stage directions (Story Kit 0.3.0): the calls the game runs when the line shows
    /// (AddConversant, RemoveConversant, PlayMusic, PlaySoundEffect, UnlockAchievement, SetRichPresence…), a list
    /// separated by ";" that the game turns into Lua call by call. "set" puts "expression" in their place ("" for none),
    /// "append" adds it after them, "remove" takes out the one call "expression" names (it must be there). Not "only":
    /// the stage directions are calls, not Lua with rules (a rule goes on a copy of the line, as a replaced text's).</summary>
    static void SetStage(JsonElement e, EditResult r, FlowStore store, Shared shared, string modId, string type)
    {
        if (type != "FlowDialogueFragment") throw new EditFailed("only a line has stage directions");
        var mode = Str(e, "mode") ?? "set";
        var add = Str(e, "expression") ?? throw new EditFailed("a setCode needs \"expression\"");
        if (mode is not ("set" or "append" or "remove")) throw new EditFailed($"\"{mode}\" is not a way to change stage directions the runtime knows (set, append, remove)");
        if ((Str(e, "only") ?? "").Trim().Length > 0) throw new EditFailed("stage directions can't wait on a rule (\"only\"); put the rule on a copy of the line instead");
        var anchor = store.Get(r.Anchor);
        // An edit written against an index before format 11 has a fingerprint without the stage directions: it can't
        // tell whether the game changed them, so it can't change them either.
        var expect = Str(e, "expect");
        var old = Str(anchor, "StageDirections") ?? "";
        if (old.Trim().Length > 0 && Fingerprint.Node(type, anchor) != expect && !(shared.TextChangedBy.TryGetValue(r.Anchor, out var c) && c.mod == modId && c.before == expect))
            throw new EditFailed("its fingerprint of the line leaves out the line's stage directions (written against an older dialogue index), so the runtime can't tell whether the game changed them");
        var calls = StageCalls(old);
        var mine = StageCalls(add);
        string next;
        if (mode == "set") next = string.Join("; ", mine);
        else if (mode == "append")
        {
            if (mine.Count == 0) throw new EditFailed("it adds no stage directions");
            next = string.Join("; ", calls.Concat(mine));
        }
        else
        {
            if (mine.Count != 1) throw new EditFailed("a removal names one call of the stage directions");
            int at = calls.FindIndex(x => SameCall(x, mine[0]));
            if (at < 0) throw new EditFailed($"the line's stage directions no longer have {mine[0]}");
            calls.RemoveAt(at);
            next = string.Join("; ", calls);
        }
        var a = store.Edit(r.Anchor);
        shared.Changing(r.Anchor, modId, type, a);
        a["StageDirections"] = next;
    }

    /// <summary>The calls of stage directions: split at ";" outside quotes, trimmed, empty ones left out.</summary>
    internal static List<string> StageCalls(string sd)
    {
        var list = new List<string>();
        var cur = new StringBuilder();
        bool quoted = false;
        foreach (var ch in sd ?? "")
        {
            if (ch == '"') quoted = !quoted;
            if (ch == ';' && !quoted) { if (cur.ToString().Trim().Length > 0) list.Add(cur.ToString().Trim()); cur.Clear(); continue; }
            cur.Append(ch);
        }
        if (cur.ToString().Trim().Length > 0) list.Add(cur.ToString().Trim());
        return list;
    }

    /// <summary>Two calls are the same when they differ only in spaces outside quotes.</summary>
    internal static bool SameCall(string a, string b)
    {
        static string Squeeze(string s)
        {
            var sb = new StringBuilder(); bool q = false;
            foreach (var ch in s) { if (ch == '"') q = !q; if (!q && char.IsWhiteSpace(ch)) continue; sb.Append(ch); }
            return sb.ToString();
        }
        return Squeeze(a) == Squeeze(b);
    }

    /// <summary>An instruction's or condition's new Lua: "add" set in place of "old", added to it, or combined with it;
    /// with "only" (a rule), the change holds only while the rule does, and the game's own code runs otherwise.</summary>
    internal static string Combine(bool cond, string mode, string old, string add, string only)
    {
        bool none = old.Trim().Length == 0;
        if (cond)
        {
            string o = old.Trim(), n = add.Trim();
            if (only.Length == 0) return mode == "set" || none ? n : mode == "and" ? $"({o}) && ({n})" : $"({o}) || ({n})";
            if (none) o = "true";
            return mode == "set" ? $"(({only}) && ({n})) || (!({only}) && ({o}))" : mode == "and" ? $"({o}) && (!({only}) || ({n}))" : $"({o}) || (({only}) && ({n}))";
        }
        if (only.Length == 0) return mode == "append" && !none ? old.TrimEnd() + "\n" + add : add;
        string Block(string t) => string.Join("\n", t.Trim().Split('\n').Select(l => "  " + l.TrimEnd()));
        if (mode == "append") return (none ? "" : old.TrimEnd() + "\n") + $"if {only} then\n{Block(add)}\nend";
        return none ? $"if {only} then\n{Block(add)}\nend" : $"if {only} then\n{Block(add)}\nelse\n{Block(old)}\nend";
    }

    /// <summary>relink: where the anchor leads changes (a jump's target, or one link of an output pin). With "only" (a
    /// rule) and "entry" (an id for it), the change holds only while the rule does: a new condition beside the anchor
    /// takes the link's place, leading to the new node where the rule holds and to the old one where it doesn't.</summary>
    static void Relink(JsonElement e, EditResult r, FlowStore store, World world, World.Conv conv, JsonObject anchor, string parent, int pin, string to, Shared shared, string modId)
    {
        var from = Str(e, "from");
        var only = (Str(e, "only") ?? "").Trim();
        if (e.TryGetProperty("nodes", out _)) throw new EditFailed("a relink adds no nodes");
        string cond = null;
        if (only.Length > 0)
        {
            cond = Str(e, "entry");
            if (string.IsNullOrEmpty(cond)) throw new EditFailed("a relink that waits on a rule (\"only\") needs \"entry\": the id of the condition it adds");
            if (store.Get(cond) != null) throw new EditFailed($"the new node {cond} has an Id the game (or a mod) already uses");
        }
        bool Option(string id) => store.TypeOf(id) == "FlowDialogueFragment" && world.IsPlayer(Str(store.Get(id), "Speaker") ?? "");
        JsonObject Condition(string where, List<string> yes, List<string> no)
        {
            var (x, y) = store.PositionOf(r.Anchor);
            var c = Complete("FlowCondition", new JsonObject
            {
                ["Id"] = cond, ["Parent"] = where, ["Expression"] = only, ["DisplayName"] = only.Split('\n')[0],
                ["Position"] = new JsonObject { ["x"] = x + 40, ["y"] = y + 260 },
                ["OutputPins"] = new JsonArray(new JsonObject { ["NextNodeIds"] = new JsonArray(yes.Select(i => (JsonNode)i).ToArray()) },
                    new JsonObject { ["NextNodeIds"] = new JsonArray(no.Select(i => (JsonNode)i).ToArray()) }),
            });
            return c;
        }
        void AddCondition(JsonObject c)
        {
            store.Add("FlowCondition", c);
            r.Nodes.Add(cond); r.Conditions.Add((cond, only));
        }
        if (store.TypeOf(r.Anchor) == "FlowJump")
        {
            if (to == null) throw new EditFailed("a jump's new target needs \"to\"");
            if (from == null) throw new EditFailed("a jump's relink needs \"from\", the node it jumps to now");
            if ((Str(anchor, "Target") ?? "") != from) throw new EditFailed($"the jump no longer goes to {from}, as the edit expects");
            if (to == r.Anchor) throw new EditFailed("a jump can't jump to itself");
            if (cond != null)
            {
                // The condition sits beside both places the jump can go, so both must be in one part of the conversation.
                var where = Str(store.Get(to), "Parent") ?? "";
                if ((Str(store.Get(from), "Parent") ?? "") != where)
                    throw new EditFailed("a jump can wait on a rule only when the place it goes now and the new one are in the same part of the conversation");
                AddCondition(Condition(where, new() { to }, new() { from }));
                store.Retarget(r.Anchor, cond);
                return;
            }
            store.Retarget(r.Anchor, to);
            return;
        }
        if (from == null && to == null) throw new EditFailed("a relink needs \"from\" (the link to change or remove), \"to\" (the new link), or both");
        if (to == r.Anchor) throw new EditFailed("a node can't lead to itself");
        var pins = Pins(anchor);
        if (pin >= pins.Count && from != null) throw new EditFailed($"{r.Anchor} has no output {pin}");
        var ids = pin < pins.Count ? Ids(pins[pin] as JsonObject) : new List<string>();
        if (from != null && !ids.Contains(from)) throw new EditFailed($"{r.Anchor} no longer leads to {from}, as the edit expects");
        List<string> next;
        if (from != null && to != null) next = ids.Select(x => x == from ? to : x).Distinct(StringComparer.Ordinal).ToList();
        else if (to != null) next = ids.Contains(to) ? ids : ids.Append(to).ToList();
        else next = ids.Where(x => x != from).ToList();
        if (next.Count == 0 && store.TypeOf(r.Anchor) != "FlowCondition")
            throw new EditFailed("removing that link leaves the node with nowhere to go; end the conversation there, or continue at another line, instead");
        JsonObject c0 = null;
        if (cond != null)
        {
            // Changed: the condition leads to the new node or the old one, so the flow always goes on. Added or removed:
            // where the rule doesn't hold (or holds) the condition leads nowhere, which the game reads as "not offered"
            // only for an answer in a menu; a step of the flow that led nowhere would stop the conversation.
            if (from != null && to != null) { c0 = Condition(parent, new() { to }, new() { from }); next = ids.Select(x => x == from ? cond : x).Distinct(StringComparer.Ordinal).ToList(); }
            else if (to != null)
            {
                if (!Option(to)) throw new EditFailed("a way on that is added only while a rule holds must be an answer in a menu (a line of the player); a step of the conversation would stop it where the rule doesn't hold");
                if (ids.Contains(to)) throw new EditFailed($"{r.Anchor} already leads to {to}");
                c0 = Condition(parent, new() { to }, new()); next = ids.Append(cond).ToList();
            }
            else
            {
                if (!Option(from)) throw new EditFailed("a way on that is removed only while a rule holds must be an answer in a menu (a line of the player); a step of the conversation would stop it where the rule holds");
                c0 = Condition(parent, new(), new() { from }); next = ids.Select(x => x == from ? cond : x).ToList();
            }
        }
        // A node no link reaches any more could become a start of its container: pin the starts first.
        if (from != null) store.PinStarts(parent);
        if (c0 != null) AddCondition(c0);
        var a = store.Edit(r.Anchor);
        pins = Pins(a);
        while (pins.Count <= pin) pins.Add(new JsonObject { ["NextNodeIds"] = new JsonArray() });
        SetIds(pins[pin], next);
        if (Bool(a, "IsExitNode") && next.Count > 0 && to != null) a["IsExitNode"] = false;
    }


    /// <summary>move (Story Kit 0.7.0): a node of the game plays somewhere else in its conversation. The anchor is a line,
    /// an instruction or a box, put "after" the node "to" names (on its output "pin") or "before" it; what led to it goes
    /// on at what followed it. Or an answer, put "after" or "before" another answer: it joins that one's menus, at that
    /// place, and keeps what follows it. "ids": three ids for the nodes it may need where a link alone can't say it (a hub
    /// or a condition where it was, and with "only", a rule, the conditions around its new place).</summary>
    static void Move(JsonElement e, EditResult r, FlowStore store, World world, World.Conv conv, string parent, int pin, string to)
    {
        var x = r.Anchor;
        var type = store.TypeOf(x);
        var place = Str(e, "place") ?? "after";
        var only = (Str(e, "only") ?? "").Trim();
        if (to == null) throw new EditFailed("a move needs \"to\": the line it goes after or before");
        if (place is not ("after" or "before")) throw new EditFailed($"\"{place}\" is not a place the runtime knows (after, before)");
        if (e.TryGetProperty("nodes", out _)) throw new EditFailed("a move adds no nodes");
        if (to == x) throw new EditFailed("a line can't move next to itself");
        var ids = e.TryGetProperty("ids", out var idl) && idl.ValueKind == JsonValueKind.Array ? idl.EnumerateArray().Select(v => v.ValueKind == JsonValueKind.String ? v.GetString() : "").ToList() : new List<string>();
        if (ids.Count != 3 || ids.Any(string.IsNullOrEmpty) || ids.Distinct(StringComparer.Ordinal).Count() != 3) throw new EditFailed("a move needs \"ids\": three ids for the nodes it may need");
        foreach (var id in ids) if (store.Get(id) != null) throw new EditFailed($"the new node {id} has an Id the game (or a mod) already uses");
        bool Player(string id) => store.TypeOf(id) == "FlowDialogueFragment" && world.IsPlayer(Str(store.Get(id), "Speaker") ?? "");
        bool Ends(string id) => store.TypeOf(id) == "FlowInstruction" && System.Text.RegularExpressions.Regex.IsMatch(Str(store.Get(id), "Expression") ?? "", @"\bEnd\s*\(");
        var there = Str(store.Get(to), "Parent") ?? "";
        List<string> Outs(string id, int p) { var ps = Pins(store.Get(id)); return p < ps.Count ? Ids(ps[p] as JsonObject) : new(); }
        void SetOuts(string id, int p, List<string> next)
        {
            var ps = Pins(store.Edit(id));
            while (ps.Count <= p) ps.Add(new JsonObject { ["NextNodeIds"] = new JsonArray() });
            SetIds(ps[p], next.Distinct(StringComparer.Ordinal).ToList());
        }

        if (Player(x))
        {
            // An answer: into the menus of another answer, at a place among them.
            if (!Player(to)) throw new EditFailed("an answer can only move beside another answer");
            if (only.Length > 0) throw new EditFailed("an answer can't move only while a rule holds");
            if (there != parent) throw new EditFailed($"the answer it moves beside ({to}) is not in the same part of the conversation");
            var from = store.Holders(x, parent);
            var into = store.Holders(to, parent);
            if (from.Count == 0) throw new EditFailed("the answer is no longer in a menu");
            if (into.Count == 0) throw new EditFailed("the answer it moves beside is no longer in a menu");
            if (store.JumpsThere(x).Count > 0) throw new EditFailed("a jump of the game goes straight to the answer, so it can't move");
            if (!store.ReachedWithout(conv.root, x).Contains(to)) throw new EditFailed("an answer can't move into what follows it");
            var menus = MenusOf(store, x, parent);
            var sure = menus.Select(m => store.Always(Outs(m.menu, m.pin))).ToList();
            // Its place: between the answer it goes beside and the next one of those menus (the game shows a menu's
            // answers by canvas position, top to bottom, then left to right).
            var (px, py) = store.PositionOf(to);
            var beside = MenusOf(store, to, parent).SelectMany(m => store.Gather(m.menu, m.pin)).Distinct(StringComparer.Ordinal).Where(o => o != x && o != to).Select(store.PositionOf);
            var next = place == "after" ? beside.Where(p => p.y > py || p.y == py && p.x > px).OrderBy(p => p.y).ThenBy(p => p.x).ToList()
                : beside.Where(p => p.y < py || p.y == py && p.x < px).OrderByDescending(p => p.y).ThenByDescending(p => p.x).ToList();
            int d = place == "after" ? 1 : -1;
            var at = next.Count == 0 ? (x: px, y: py + d) : next[0].y == py ? (x: (px + next[0].x) / 2, y: py) : (x: px, y: (py + next[0].y) / 2);
            foreach (var (h, p) in from) SetOuts(h, p, Outs(h, p).Where(i => i != x).ToList());
            foreach (var (h, p) in into) SetOuts(h, p, Outs(h, p).Append(x).ToList());
            store.Edit(x)["Position"] = new JsonObject { ["x"] = at.x, ["y"] = at.y };
            for (int i = 0; i < menus.Count; i++)
                if (sure[i] ? !store.Always(Outs(menus[i].menu, menus[i].pin)) : store.Gather(menus[i].menu, menus[i].pin).Count == 0)
                    throw new EditFailed("it is the only answer there, so the conversation would stop without it");
            return;
        }

        if (type is not ("FlowDialogueFragment" or "FlowInstruction" or "FlowFragment" or "FlowDialogue") || Ends(x)) throw new EditFailed("only a line, an answer, changes or a part of the conversation can move");
        if (store.IsInside(to, x)) throw new EditFailed("a part can't move into itself");
        if (only.Length > 0 && there != parent) throw new EditFailed("a line can move to another part of the conversation only for good, not while a rule holds");
        if (place == "after" && (store.TypeOf(to) == "FlowJump" || Ends(to))) throw new EditFailed("nothing can play after a jump or the end of the conversation");
        if (place == "before")
        {
            if (Player(to)) throw new EditFailed("a line can't play before one answer of a menu");
            if (store.Holders(to, there).Any(h => Outs(h.id, h.pin).Any(i => i != to))) throw new EditFailed("the line it moves before is one of several ways on");
        }
        store.PinStarts(parent);
        if (there != parent) store.PinStarts(there);
        void Add(string kind, int k, string where, (double x, double y) pos, params List<string>[] ways)
        {
            var n = new JsonObject
            {
                ["Id"] = ids[k], ["Parent"] = where, ["Position"] = new JsonObject { ["x"] = pos.x, ["y"] = pos.y },
                ["OutputPins"] = new JsonArray(ways.Select(w => (JsonNode)new JsonObject { ["NextNodeIds"] = new JsonArray(w.Select(i => (JsonNode)i).ToArray()) }).ToArray()),
            };
            if (kind == "FlowCondition") { n["Expression"] = only; n["DisplayName"] = only.Split('\n')[0]; r.Conditions.Add((ids[k], only)); }
            store.Add(kind, Complete(kind, n));
            r.Nodes.Add(ids[k]);
        }

        // Out of its place: what led to it goes on at what followed it.
        bool exit = Bool(store.Get(x), "IsExitNode");
        var outs = exit ? new List<string>() : Outs(x, 0).Where(i => i != x).ToList();
        var here = store.Holders(x, parent);
        if (only.Length > 0 || Bool(store.Get(x), "IsStartNode") || outs.Count != 1 && store.JumpsThere(x).Count > 0 || here.Any(h => Outs(h.id, h.pin).Count > 1))
        {
            if (only.Length > 0) Add("FlowCondition", 0, parent, store.PositionOf(x), outs, new() { x });
            else Add("FlowHub", 0, parent, store.PositionOf(x), outs);
            store.Relink(x, ids[0], parent, store.Get(ids[0]));
        }
        else
        {
            foreach (var (h, p) in here) if (h != x) SetOuts(h, p, outs);
            foreach (var j in store.JumpsThere(x)) store.Retarget(j, outs[0]);
        }

        // Into the new one.
        var on = store.Edit(x);
        if (there != parent) store.Rehome(x, there);
        List<string> then;
        if (place == "after")
        {
            var y = store.Edit(to);
            bool last = Bool(y, "IsExitNode");
            then = last ? new() : Outs(to, pin);
            if (last) y["IsExitNode"] = false;
            on["IsExitNode"] = last && only.Length == 0;
            if (only.Length > 0) Add("FlowCondition", 1, there, store.PositionOf(to), new() { x }, then);
            SetOuts(to, pin, new() { only.Length > 0 ? ids[1] : x });
        }
        else
        {
            then = new() { to };
            on["IsExitNode"] = false;
            var pos = store.PositionOf(to);
            if (only.Length > 0) { Add("FlowCondition", 1, there, pos, new() { x }, new() { to }); store.Relink(to, ids[1], there, store.Get(ids[1])); }
            else { store.Relink(to, x, there, on); on["Position"] = new JsonObject { ["x"] = pos.x, ["y"] = pos.y }; }
        }
        if (only.Length > 0) { Add("FlowCondition", 2, parent, store.PositionOf(x), then, outs); then = new() { ids[2] }; }
        SetOuts(x, 0, then);
    }

    /// <summary>The ids of a list of {"id", "expect"} game lines in an edit: each must be in the game, beside the anchor (in its
    /// container) and as the edit saw it.</summary>
    static List<string> Beside(JsonElement e, string field, string what, FlowStore store, string parent, Shared shared, string modId)
    {
        var ids = new List<string>();
        if (!e.TryGetProperty(field, out var arr)) return ids;
        if (arr.ValueKind != JsonValueKind.Array) throw new EditFailed($"\"{field}\" must be a list");
        foreach (var l in arr.EnumerateArray())
        {
            var id = l.ValueKind == JsonValueKind.Object ? Str(l, "id") : null;
            if (id == null || store.Get(id) == null) throw new EditFailed($"the {what} ({id ?? "none"}) is not in the game any more");
            if ((Str(store.Get(id), "Parent") ?? "") != parent) throw new EditFailed($"the {what} ({id}) is not in the same part of the conversation as the line it edits");
            Expect(store, id, Str(l, "expect"), what, shared, modId);
            ids.Add(id);
        }
        return ids;
    }

    /// <summary>The node is as the edit saw it: as the game has it, or as it was before this same mod replaced its text.</summary>
    static void Expect(FlowStore store, string id, string expect, string what, Shared shared, string modId)
    {
        if (string.IsNullOrEmpty(expect)) throw new EditFailed($"it has no fingerprint for the {what} ({id}), so the runtime can't tell whether the game changed it");
        var node = store.Get(id);
        // The fingerprint as the index writes it now, or as an index before format 11 did (without stage directions).
        if (Fingerprint.NodeFits(store.TypeOf(id), node, expect)) return;
        var changed = shared.TextChangedBy.TryGetValue(id, out var c);
        if (changed && c.mod == modId && (c.before == expect || c.beforeOld == expect)) return;
        throw new EditFailed(changed && c.mod != modId
            ? $"mod '{c.mod}' (loaded earlier) changed the {what} ({id}), so this edit no longer fits it"
            : $"the game changed the {what} ({id}) since the edit was written");
    }

    /// <summary>The edit's new nodes, completed: every field the game reads, in the game's order.</summary>
    static List<(string type, JsonObject node)> NewNodes(JsonElement e, EditResult r, FlowStore store, World world, World.Conv conv, JsonObject anchor, string parent)
    {
        var list = new List<(string, JsonObject)>();
        if (!e.TryGetProperty("nodes", out var nodes)) return list;
        if (nodes.ValueKind != JsonValueKind.Array) throw new EditFailed("\"nodes\" must be a list");
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var ax = store.PositionOf(r.Anchor);
        foreach (var raw in nodes.EnumerateArray())
        {
            if (raw.ValueKind != JsonValueKind.Object) throw new EditFailed("a new node is not an object");
            var src = JsonNode.Parse(raw.GetRawText(), documentOptions: StoryMod.JsonOptions)!.AsObject();
            var type = Str(src, "$type") ?? "";
            if (!NewTypes.Contains(type)) throw new EditFailed($"a new node has \"$type\" '{type}'; use one of {string.Join(", ", NewTypes)}");
            var id = Str(src, "Id");
            if (string.IsNullOrEmpty(id)) throw new EditFailed("a new node has no Id");
            if (!seen.Add(id) || store.Get(id) != null) throw new EditFailed($"the new node {id} has an Id the game (or a mod) already uses");
            JsonObject baseNode = Str(src, "$copyOf") == "$anchor" ? JsonNode.Parse(anchor.ToJsonString())!.AsObject() : new JsonObject();
            if (Str(src, "$copyOf") == "$anchor")
            {
                if (store.TypeOf(r.Anchor) != type) throw new EditFailed($"a copy of the anchor must have its type ({store.TypeOf(r.Anchor)})");
                baseNode.Remove("$type"); baseNode["IsStartNode"] = false;
            }
            foreach (var (k, v) in src) baseNode[k] = v == null ? null : JsonNode.Parse(v.ToJsonString());
            var p = Str(baseNode, "Parent");
            bool beside = string.IsNullOrEmpty(p) || p == "$parent";
            if (beside) baseNode["Parent"] = parent;
            // Beside the anchor, new nodes sit just below it on the canvas (only a menu's order depends on positions).
            if (beside || baseNode["Position"] is not JsonObject)
            {
                var (dx, dy) = baseNode["Position"] is JsonObject po ? (Num(po, "x"), Num(po, "y")) : (0, 0);
                baseNode["Position"] = new JsonObject { ["x"] = ax.x + 40 + dx * 0.25, ["y"] = ax.y + 260 + dy * 0.25 };
            }
            if (type == "FlowDialogueFragment")
            {
                var sp = Str(baseNode, "Speaker") ?? "";
                baseNode["Speaker"] = world.Speaker(sp, conv, $"the new line {id}");
            }
            if (type == "FlowJump")
            {
                var tg = Str(baseNode, "Target");
                if (string.IsNullOrEmpty(tg) || store.Get(tg) == null) throw new EditFailed($"the new jump {id} goes to {(string.IsNullOrEmpty(tg) ? "nothing" : tg)}, which is not in the game");
                if (!store.IsInside(tg, conv.root)) throw new EditFailed($"the new jump {id} goes to {tg}, which is not part of '{r.Conversation}'");
            }
            list.Add((type, Complete(type, baseNode)));
        }
        // Parents must be the anchor's container or one of the new containers.
        var newContainers = new HashSet<string>(list.Where(x => x.Item1 == "FlowFragment").Select(x => Str(x.Item2, "Id")), StringComparer.Ordinal);
        foreach (var (_, node) in list)
        {
            var p = Str(node, "Parent");
            if (p != parent && !newContainers.Contains(p)) throw new EditFailed($"the new node {Str(node, "Id")} is placed in {p}, outside the conversation part it edits");
        }
        return list;
    }

    /// <summary>A node with every field the game's record has, in its order; given values win.</summary>
    static JsonObject Complete(string type, JsonObject n)
    {
        var o = new JsonObject
        {
            ["$type"] = type, ["Id"] = Str(n, "Id"), ["Parent"] = Str(n, "Parent"), ["ZIndex"] = Clone(n["ZIndex"]) ?? JsonValue.Create(0),
            ["Color"] = Clone(n["Color"]) ?? Color(type), ["Text"] = Str(n, "Text") ?? "",
            ["Position"] = Clone(n["Position"]), ["Size"] = Clone(n["Size"]) ?? new JsonObject { ["w"] = 225, ["h"] = 150 },
            ["OutputPins"] = Clone(n["OutputPins"]) ?? new JsonArray(),
            ["IsStartNode"] = Bool(n, "IsStartNode"), ["IsExitNode"] = Bool(n, "IsExitNode"),
        };
        switch (type)
        {
            case "FlowDialogueFragment":
                o["MenuText"] = Str(n, "MenuText") ?? ""; o["StageDirections"] = Str(n, "StageDirections") ?? ""; o["Speaker"] = Str(n, "Speaker") ?? "";
                break;
            case "FlowCondition":
            case "FlowInstruction":
                o["DisplayName"] = Str(n, "DisplayName") ?? (Str(n, "Expression") ?? "").Split('\n')[0];
                o["Expression"] = Str(n, "Expression") ?? "";
                break;
            case "FlowJump":
                o["Target"] = Str(n, "Target") ?? "";
                break;
            case "FlowRoll":
                // The flow stops here until it is answered from outside (FlowRunner.SubmitRollResult): a scene. Output 0: it
                // was played; 1: it could not be shown.
                o["DisplayName"] = Str(n, "DisplayName") ?? ""; o["RollType"] = Str(n, "RollType") ?? "";
                o["Difficulty"] = Clone(n["Difficulty"]) ?? JsonValue.Create(0); o["RollNodeModifiers"] = new JsonArray();
                break;
            default:
                o["DisplayName"] = Str(n, "DisplayName") ?? "";
                break;
        }
        int want = type is "FlowCondition" or "FlowRoll" ? 2 : 1;
        var pins = (JsonArray)o["OutputPins"];
        while (pins.Count < want) pins.Add(new JsonObject { ["NextNodeIds"] = new JsonArray() });
        foreach (var pin in pins) if (pin is JsonObject po && po["NextNodeIds"] is not JsonArray) po["NextNodeIds"] = new JsonArray();
        foreach (var (k, v) in n) if (k.StartsWith("$", StringComparison.Ordinal) && k != "$type") o[k] = Clone(v);
        return o;
    }

    static JsonObject Color(string type) => type switch
    {
        "FlowCondition" => new JsonObject { ["r"] = 1, ["g"] = 0.75, ["b"] = 0 },
        "FlowInstruction" => new JsonObject { ["r"] = 0.6, ["g"] = 0.8, ["b"] = 0.6 },
        "FlowHub" => new JsonObject { ["r"] = 0, ["g"] = 0, ["b"] = 0 },
        "FlowFragment" => new JsonObject { ["r"] = 0.5, ["g"] = 0.5, ["b"] = 0.5 },
        _ => new JsonObject { ["r"] = 0.78, ["g"] = 0.89, ["b"] = 0.91 },
    };

    /// <summary>Whether a new node links to <paramref name="id"/> (a placeholder: before <see cref="Fill"/>).</summary>
    static bool LinksTo(List<(string type, JsonObject node)> created, string id) =>
        created.Any(c => Pins(c.node).Any(p => Ids(p as JsonObject).Contains(id)));

    /// <summary>Replaces the placeholders in the new nodes' links: "$next" (the old continuation), "$anchor", "$to".
    /// With <paramref name="exit"/>, the nodes that end the inserted part take over the anchor's exit flag.</summary>
    static void Fill(List<(string type, JsonObject node)> created, string anchor, List<string> next, string to, bool exit)
    {
        foreach (var (type, node) in created)
            foreach (var pin in Pins(node))
            {
                var ids = Ids(pin as JsonObject);
                var res = new List<string>();
                bool hadNext = false;
                foreach (var id in ids)
                {
                    if (id == "$next") { res.AddRange(next); hadNext = true; }
                    else if (id == "$anchor") res.Add(anchor);
                    else if (id == "$to") res.Add(to ?? throw new EditFailed("a new node links to \"$to\", but the edit has no \"to\""));
                    else if (id.StartsWith("$", StringComparison.Ordinal)) throw new EditFailed($"a new node links to '{id}', which the runtime doesn't know");
                    else res.Add(id);
                }
                SetIds((JsonObject)pin, res.Distinct(StringComparer.Ordinal).ToList());
                if (exit && hadNext && type != "FlowFragment") node["IsExitNode"] = true;
            }
    }

    /// <summary>The menus an option is listed in: each nearest node above it that is not a condition (found through
    /// conditions), with the pin the option hangs from; by id. An option that several lines lead to (one per path
    /// through the conversation) is in several menus.</summary>
    static List<(string menu, int pin)> MenusOf(FlowStore store, string option, string parent)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var queue = new List<string> { option };
        var found = new List<(string, int)>();
        while (queue.Count > 0)
        {
            var cur = queue[0]; queue.RemoveAt(0);
            if (!seen.Add(cur)) continue;
            foreach (var (holder, pin) in store.Holders(cur, parent).OrderBy(h => h.id, StringComparer.Ordinal))
            {
                if (store.TypeOf(holder) == "FlowCondition") queue.Add(holder);
                else found.Add((holder, pin));
            }
        }
        return found.Distinct().OrderBy(f => f.Item1, StringComparer.Ordinal).ThenBy(f => f.Item2).ToList();
    }

    static JsonNode Clone(JsonNode n) => n == null ? null : JsonNode.Parse(n.ToJsonString());

    internal static JsonArray Pins(JsonObject n)
    {
        if (n["OutputPins"] is not JsonArray a) n["OutputPins"] = a = new JsonArray();
        return a;
    }
    static List<string> PinIds(JsonNode pin) => Ids(pin as JsonObject);
    internal static List<string> Ids(JsonObject pin)
    {
        var l = new List<string>();
        if (pin?["NextNodeIds"] is JsonArray a) foreach (var x in a) if (x is JsonValue v && v.TryGetValue<string>(out var s)) l.Add(s);
        return l;
    }
    internal static void SetIds(JsonNode pin, List<string> ids)
    {
        var a = new JsonArray(); foreach (var i in ids) a.Add(i);
        ((JsonObject)pin)["NextNodeIds"] = a;
    }
    internal static string Str(JsonObject o, string k) => o?[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
    static string Str(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    internal static bool Bool(JsonObject o, string k) => o?[k] is JsonValue v && v.TryGetValue<bool>(out var b) && b;
    internal static double Num(JsonObject o, string k) => o?[k] is JsonValue v && v.TryGetValue<double>(out var d) ? d : 0;

    /// <summary>Conversations and characters, read from the (small) entity files.</summary>
    internal sealed class World
    {
        public sealed class Conv { public string name, dialogue, root; public List<string> packs = new(); }
        readonly Dictionary<string, Conv> _convs = new(StringComparer.Ordinal);
        readonly Dictionary<string, (string name, bool player, List<string> packs)> _chars = new(StringComparer.Ordinal);

        public World(IDatabaseTexts db, FlowStore store)
        {
            var paths = store.DialoguePaths();
            foreach (var (file, group) in new[] { ("ConversationData", "ConversationProperties"), ("NarrationData", "NarrationProperties") })
                if (db.Has(file))
                    FlowItems.Each(MergeDb.Utf8Of(db, file), x =>
                    {
                        var name = FlowItems.Str(x, "NameInDatabase"); if (name == null) return;
                        var c = new Conv { name = name, dialogue = x.TryGetProperty(group, out var g) ? FlowItems.Str(g, "Dialogue") ?? "" : "" };
                        if (x.TryGetProperty("StoryPacks", out var sp) && sp.ValueKind == JsonValueKind.Array)
                            foreach (var p in sp.EnumerateArray()) if (p.ValueKind == JsonValueKind.String) c.packs.Add(p.GetString());
                        c.root = paths.byPath.TryGetValue(c.dialogue, out var r) ? r : paths.byName.TryGetValue(c.dialogue, out var r2) ? r2 : null;
                        _convs.TryAdd(name, c);
                    });
            // Each story's epilogue, by its dialogue-index name ("$epilogue:StoryPack_Rizia").
            foreach (var (pack, path) in DialogueIndex.Epilogues(db))
                _convs.TryAdd(DialogueIndex.EpilogueName(pack), new Conv { name = DialogueIndex.EpilogueName(pack), dialogue = path, packs = { pack },
                    root = paths.byPath.TryGetValue(path, out var r) ? r : paths.byName.TryGetValue(path, out var r2) ? r2 : null });
            // And its prologue ("$prologue:StoryPack_Main").
            foreach (var (pack, path) in DialogueIndex.Prologues(db))
                _convs.TryAdd(DialogueIndex.PrologueName(pack), new Conv { name = DialogueIndex.PrologueName(pack), dialogue = path, packs = { pack },
                    root = paths.byPath.TryGetValue(path, out var r) ? r : paths.byName.TryGetValue(path, out var r2) ? r2 : null });
            if (db.Has("CharacterData"))
                FlowItems.Each(MergeDb.Utf8Of(db, "CharacterData"), x =>
                {
                    var id = FlowItems.Str(x, "Id"); if (id == null) return;
                    var packs = new List<string>();
                    if (x.TryGetProperty("StoryPacks", out var sp) && sp.ValueKind == JsonValueKind.Array)
                        foreach (var p in sp.EnumerateArray()) if (p.ValueKind == JsonValueKind.String) packs.Add(p.GetString());
                    bool player = x.TryGetProperty("CharacterProperties", out var cp) && FlowItems.True(cp, "IsPlayer");
                    _chars[id] = (FlowItems.Str(x, "NameInDatabase") ?? id, player, packs);
                });
        }

        public Conv Conversation(string name) => _convs.TryGetValue(name, out var c) ? c : null;
        public IEnumerable<Conv> Conversations => _convs.Values;
        /// <summary>A character's id by its NameInDatabase (null when the game has none).</summary>
        public string CharacterId(string name) => _chars.Where(c => c.Value.name == name).Select(c => c.Key).OrderBy(k => k, StringComparer.Ordinal).FirstOrDefault();
        public bool IsPlayer(string id) => _chars.TryGetValue(id, out var c) && c.player;

        /// <summary>The speaker id for a new line: "$player" is the story's player character; a player character of
        /// another story is refused (the game would never make the option clickable).</summary>
        public string Speaker(string speaker, Conv conv, string what)
        {
            if (speaker == "$action")
            {
                // The story's player character for actions (Player_Romus_Italic): the italic twin of "$player".
                string main = Speaker("$player", conv, what);
                var italic = _chars.Where(c => c.Value.player && c.Value.name.Contains("Italic", StringComparison.OrdinalIgnoreCase) && (c.Value.packs.Count == 0 || c.Value.packs.Any(conv.packs.Contains)))
                    .OrderBy(c => c.Value.name.StartsWith(_chars[main].name, StringComparison.Ordinal) ? 0 : 1).ThenBy(c => c.Key, StringComparer.Ordinal).FirstOrDefault();
                return italic.Key ?? main;
            }
            if (speaker == "$player")
            {
                var ps = _chars.Where(c => c.Value.player && (c.Value.packs.Count == 0 || c.Value.packs.Any(conv.packs.Contains))).ToList();
                var pick = ps.Where(c => !c.Value.name.Contains("Italic", StringComparison.OrdinalIgnoreCase)).OrderBy(c => c.Value.name.Length).ThenBy(c => c.Key, StringComparer.Ordinal).FirstOrDefault();
                if (pick.Key == null) pick = ps.OrderBy(c => c.Key, StringComparer.Ordinal).FirstOrDefault();
                return pick.Key ?? throw new EditFailed($"'{conv.name}' belongs to no story with a player character");
            }
            if (!_chars.TryGetValue(speaker, out var ch)) throw new EditFailed($"{what} is spoken by '{speaker}', who is not a character of the game");
            if (ch.player && ch.packs.Count > 0 && !ch.packs.Any(conv.packs.Contains))
                throw new EditFailed($"{what} is spoken by {ch.name}, the player of another story; use {string.Join(" or ", _chars.Where(c => c.Value.player && c.Value.packs.Any(conv.packs.Contains)).Select(c => c.Value.name))}");
            return speaker;
        }
    }

    /// <summary>The game's flow node files, indexed by Id and Parent; nodes are parsed only when an edit needs them.</summary>
    internal sealed class FlowStore
    {
        readonly IDatabaseTexts _db;
        readonly Dictionary<string, (byte[] bytes, int start, int end, List<(int start, int end, List<string> keys)> elems)> _files = new(StringComparer.Ordinal);
        readonly Dictionary<string, (string file, int index)> _byId = new(StringComparer.Ordinal);
        readonly Dictionary<string, List<string>> _children = new(StringComparer.Ordinal);
        /// <summary>The jumps that go, or went at some point, to a node: a jump's own Target says whether it still does.</summary>
        readonly Dictionary<string, List<string>> _jumpsTo = new(StringComparer.Ordinal);
        readonly Dictionary<string, JsonObject> _loaded = new(StringComparer.Ordinal);
        readonly HashSet<string> _dirty = new(StringComparer.Ordinal);
        readonly List<(string type, JsonObject node)> _added = new();
        readonly Dictionary<string, (string type, JsonObject node)> _addedById = new(StringComparer.Ordinal);
        // Undo log for one edit: original JSON of nodes touched, and how many nodes were added before it.
        Dictionary<string, string> _undo;

        public FlowStore(IDatabaseTexts db)
        {
            _db = db;
            var keys = new[] { "Id", "Parent", "Target" };
            foreach (var file in FlowItems.NodeFiles)
            {
                if (!db.Has(file)) continue;
                var bytes = MergeDb.Utf8Of(db, file);
                var (s, en, elems) = JsonMerge.ScanItems(bytes, keys);
                _files[file] = (bytes, s, en, elems);
                for (int i = 0; i < elems.Count; i++)
                {
                    string id = null, parent = null, target = null;
                    foreach (var k in elems[i].keys)
                    {
                        var v = k[(k.IndexOf('\0') + 1)..];
                        if (k.StartsWith("Id\0", StringComparison.Ordinal)) id = v;
                        else if (k.StartsWith("Parent\0", StringComparison.Ordinal)) parent = v;
                        else target = v;
                    }
                    if (id == null) continue;
                    _byId.TryAdd(id, (file, i));
                    (_children.TryGetValue(parent ?? "", out var l) ? l : _children[parent ?? ""] = new()).Add(id);
                    if (target != null) (_jumpsTo.TryGetValue(target, out var j) ? j : _jumpsTo[target] = new()).Add(id);
                }
            }
        }

        public JsonObject Get(string id)
        {
            if (id == null) return null;
            if (_addedById.TryGetValue(id, out var a)) return a.node;
            if (_loaded.TryGetValue(id, out var n)) return n;
            if (!_byId.TryGetValue(id, out var at)) return null;
            var f = _files[at.file];
            var (s, e, _) = f.elems[at.index];
            n = JsonNode.Parse(Encoding.UTF8.GetString(f.bytes, s, e - s)) as JsonObject;
            if (n == null) return null;
            n["$type"] = FlowItems.TypeOf(at.file);
            return _loaded[id] = n;
        }

        public string TypeOf(string id) => _addedById.TryGetValue(id, out var a) ? a.type : _byId.TryGetValue(id, out var at) ? FlowItems.TypeOf(at.file) : "";

        /// <summary>A node about to be changed: kept for undo, and written back on commit.</summary>
        public JsonObject Edit(string id)
        {
            var n = Get(id) ?? throw new EditFailed($"node {id} is gone");
            if (_undo != null && !_undo.ContainsKey(id)) _undo[id] = n.ToJsonString();
            if (!_addedById.ContainsKey(id)) _dirty.Add(id);
            return n;
        }

        public int Mark() { _undo = new(StringComparer.Ordinal); return _added.Count; }
        public void Rollback(int added)
        {
            foreach (var (id, json) in _undo ?? new())
            {
                var n = JsonNode.Parse(json)!.AsObject();
                if (_addedById.ContainsKey(id)) _addedById[id] = (_addedById[id].type, n);
                else _loaded[id] = n;
            }
            for (int i = _added.Count - 1; i >= added; i--) { _addedById.Remove(Str(_added[i].node, "Id")); _added.RemoveAt(i); }
            _undo = null;
        }

        public void Add(string type, JsonObject node)
        {
            var id = Str(node, "Id");
            _added.Add((type, node)); _addedById[id] = (type, node);
            var p = Str(node, "Parent") ?? "";
            (_children.TryGetValue(p, out var l) ? l : _children[p] = new()).Add(id);
            if (type == "FlowJump" && Str(node, "Target") is string t) JumpsTo(t).Add(id);
        }

        List<string> JumpsTo(string id) => _jumpsTo.TryGetValue(id, out var l) ? l : _jumpsTo[id] = new();

        /// <summary>A jump goes to another node (a new one may not be in the store yet).</summary>
        public void Retarget(string jump, string to)
        {
            Edit(jump)["Target"] = to;
            JumpsTo(to).Add(jump);
        }

        /// <summary>Nodes of a container (the game's and new ones).</summary>
        public IEnumerable<string> Children(string parent) => _children.TryGetValue(parent, out var l) ? l.Where(id => Get(id) is JsonObject n && (Str(n, "Parent") ?? "") == parent).ToList() : new List<string>();

        /// <summary>A node goes to another container (its old one's list keeps it; Children looks at its Parent).</summary>
        public void Rehome(string id, string parent)
        {
            Edit(id)["Parent"] = parent;
            var l = _children.TryGetValue(parent, out var c) ? c : _children[parent] = new();
            if (!l.Contains(id)) l.Add(id);
        }

        /// <summary>The jumps that go to a node now.</summary>
        public List<string> JumpsThere(string id) => JumpsTo(id).Distinct(StringComparer.Ordinal).Where(j => Str(Get(j), "Target") == id).ToList();

        /// <summary>The nodes of a dialogue the flow can come to from its start (every way, jumps, into boxes and on after
        /// them) without going through one of them.</summary>
        public HashSet<string> ReachedWithout(string root, string without)
        {
            var seen = new HashSet<string>(StringComparer.Ordinal) { without };
            var todo = new Stack<string>();
            void Starts(string box)
            {
                var kids = Children(box).Where(id => TypeOf(id) != "FlowComment").ToList();
                var marked = kids.Where(id => Bool(Get(id), "IsStartNode")).ToList();
                if (marked.Count == 0)
                {
                    var linked = new HashSet<string>(StringComparer.Ordinal);
                    foreach (var id in kids) foreach (var p in Pins(Get(id))) linked.UnionWith(PinIds(p));
                    marked = kids.Where(id => !linked.Contains(id)).ToList();
                }
                foreach (var id in marked) todo.Push(id);
            }
            Starts(root);
            while (todo.Count > 0)
            {
                var id = todo.Pop();
                if (Get(id) is not JsonObject n || !seen.Add(id)) continue;
                foreach (var p in Pins(n)) foreach (var o in PinIds(p)) todo.Push(o);
                if (TypeOf(id) == "FlowJump") { if (Str(n, "Target") is string t) todo.Push(t); }
                else if (TypeOf(id) is "FlowFragment" or "FlowDialogue") Starts(id);
            }
            seen.Remove(without);
            return seen;
        }

        /// <summary>Whether a menu has an answer whatever its rules say.</summary>
        public bool Always(List<string> ids, int depth = 0) => depth < 12 && ids.Any(id => TypeOf(id) switch
        {
            "" => false,
            "FlowCondition" => Pins(Get(id)).Count == 2 && Pins(Get(id)).All(p => Always(PinIds(p), depth + 1)),
            "FlowHub" or "FlowConnector" or "FlowInstruction" => Always(Pins(Get(id)).SelectMany(PinIds).ToList(), depth + 1),
            _ => true,
        });

        public bool IsInside(string id, string root)
        {
            var cur = Str(Get(id), "Parent");
            for (int guard = 0; guard < 64 && !string.IsNullOrEmpty(cur); guard++)
            {
                if (cur == root) return true;
                cur = Str(Get(cur), "Parent");
            }
            return false;
        }

        /// <summary>Nodes beside <paramref name="id"/> that link to it, with the pin.</summary>
        public List<(string id, int pin)> Holders(string id, string parent)
        {
            var res = new List<(string, int)>();
            foreach (var c in Children(parent))
            {
                var pins = Pins(Get(c));
                for (int p = 0; p < pins.Count; p++) if (Ids(pins[p] as JsonObject).Contains(id)) res.Add((c, p));
            }
            return res;
        }

        /// <summary>Every link to <paramref name="from"/> (beside it, jumps from anywhere, its start flag) goes to
        /// <paramref name="to"/> instead (a new node, not yet in the store).</summary>
        public void Relink(string from, string to, string parent, JsonObject toNode)
        {
            foreach (var (h, p) in Holders(from, parent))
            {
                if (h == to) continue;
                var pin = Pins(Edit(h))[p];
                SetIds(pin, Ids(pin as JsonObject).Select(x => x == from ? to : x).Distinct(StringComparer.Ordinal).ToList());
            }
            // Only the jumps that go there now: an edit before this one (of this mod or another) may have sent one elsewhere.
            foreach (var j in JumpsTo(from).Distinct(StringComparer.Ordinal).ToList())
                if (Get(j) is JsonObject n && Str(n, "Target") == from) Retarget(j, to);
            var anchor = Get(from);
            if (Bool(anchor, "IsStartNode")) { Edit(from)["IsStartNode"] = false; toNode["IsStartNode"] = true; }
        }

        /// <summary>Before a link is dropped: if the container has no start node of its own, the game starts it at one node,
        /// the leftmost of those nothing in it links to (FlowRunner.FindStartNodes); mark that one, so a node an edit cuts
        /// off can't become it.</summary>
        public void PinStarts(string parent)
        {
            var kids = Children(parent).Where(id => TypeOf(id) != "FlowComment").ToList();
            if (kids.Count == 0 || kids.Any(id => Bool(Get(id), "IsStartNode"))) return;
            var linked = new HashSet<string>(StringComparer.Ordinal);
            foreach (var id in kids) foreach (var pin in Pins(Get(id))) linked.UnionWith(PinIds(pin));
            var free = kids.Where(id => !linked.Contains(id)).ToList();
            Edit((free.Count > 0 ? free : kids).OrderBy(id => PositionOf(id).x).First())["IsStartNode"] = true;
        }

        /// <summary>The lines a menu shows from a node's pin: through conditions (both ways), hubs, instructions,
        /// links and jumps, stopping at lines.</summary>
        public List<string> Gather(string from, int pin)
        {
            var res = new List<string>(); var seen = new HashSet<string>(StringComparer.Ordinal);
            void Walk(IEnumerable<string> ids, int depth)
            {
                if (depth > 12) return;
                foreach (var id in ids)
                {
                    if (!seen.Add(id)) continue;
                    var n = Get(id); if (n == null) continue;
                    var t = TypeOf(id);
                    if (t == "FlowDialogueFragment") res.Add(id);
                    else if (t == "FlowJump") { if (Str(n, "Target") is string tg) Walk(new[] { tg }, depth + 1); }
                    else if (t is "FlowCondition" or "FlowHub" or "FlowInstruction" or "FlowConnector") Walk(Pins(n).SelectMany(PinIds), depth + 1);
                }
            }
            var pins = Pins(Get(from));
            if (pin < pins.Count) Walk(Ids(pins[pin] as JsonObject), 0);
            return res;
        }

        public (double x, double y) PositionOf(string id) => Get(id)?["Position"] is JsonObject p ? (Num(p, "x"), Num(p, "y")) : (0, 0);

        /// <summary>Dialogue keys (display names below the root joined by "/", and plain names) → dialogue id.</summary>
        public (Dictionary<string, string> byPath, Dictionary<string, string> byName) DialoguePaths()
        {
            var byPath = new Dictionary<string, string>(StringComparer.Ordinal);
            var byName = new Dictionary<string, string>(StringComparer.Ordinal);
            if (!_files.TryGetValue("FlowDialogueData", out var f)) return (byPath, byName);
            foreach (var el in f.elems)
            {
                var idKey = el.keys.FirstOrDefault(k => k.StartsWith("Id\0", StringComparison.Ordinal));
                if (idKey == null) continue;
                var id = idKey[3..];
                var parts = new List<string>();
                var cur = id;
                for (int guard = 0; guard < 64; guard++)
                {
                    var n = Get(cur); var p = Str(n, "Parent");
                    if (n == null || string.IsNullOrEmpty(p) || Get(p) == null) break;
                    parts.Add(Str(n, "DisplayName") ?? ""); cur = p;
                }
                parts.Reverse();
                byPath.TryAdd(string.Join("/", parts), id);
                byName.TryAdd(Str(Get(id), "DisplayName") ?? "", id);
            }
            return (byPath, byName);
        }

        public void Commit(Action<string, byte[]> setFile)
        {
            var byFile = new Dictionary<string, Dictionary<int, byte[]>>(StringComparer.Ordinal);
            foreach (var id in _dirty)
            {
                var at = _byId[id];
                var n = JsonNode.Parse(_loaded[id].ToJsonString())!.AsObject();
                n.Remove("$type");
                (byFile.TryGetValue(at.file, out var d) ? d : byFile[at.file] = new())[at.index] = Encoding.UTF8.GetBytes(n.ToJsonString(Files.Json));
            }
            var adds = new Dictionary<string, List<byte[]>>(StringComparer.Ordinal);
            foreach (var (type, node) in _added)
            {
                var file = type + "Data";
                (adds.TryGetValue(file, out var l) ? l : adds[file] = new()).Add(Encoding.UTF8.GetBytes(node.ToJsonString(Files.Json)));
                if (!byFile.ContainsKey(file)) byFile[file] = new();
            }
            foreach (var (file, repl) in byFile)
            {
                // The game reads some node files only when they are there, and ships none of its own (FlowRollData).
                if (!_files.TryGetValue(file, out var f) && file != "FlowRollData") throw new FormatException($"the game has no {file}");
                if (f.bytes == null) { var (s0, e0, l0) = JsonMerge.ScanItems(NoItems, new[] { "Id" }); f = (NoItems, s0, e0, l0); }
                setFile(file, JsonMerge.Rebuild(f.bytes, f.start, f.end, f.elems, repl, adds.TryGetValue(file, out var al) ? al : new()));
            }
        }
    }
}
