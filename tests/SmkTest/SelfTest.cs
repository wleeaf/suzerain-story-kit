using System.Reflection;
using System.Text.Json.Nodes;
using ModKit.Runtime;
using SuzerainModdingKit;
using SuzerainModdingKit.Character;
using SuzerainModdingKit.StoryFragments.Conversation;
using SuzerainModdingKit.StoryFragments.Conversation.NodeSelectors;
using SuzerainModdingKit.StoryFragments.Decision;
using SuzerainModdingKit.StoryPack;
using SuzerainModdingKit.Utils;
using Mode = SuzerainModdingKit.StoryFragments.Conversation.ConversationNodeHook.HookMode;
using Prio = SuzerainModdingKit.StoryFragments.Conversation.ConversationNodeHook.HookPriority;

/// <summary>The SMK stand-in's own cases: Lua translation, and registrations compiled and merged into a small made-up game.</summary>
static class SelfTest
{
    static int _fail, _pass;

    static void Case(string name) => Console.WriteLine("- " + name);
    static void Ok(bool cond, string what)
    {
        if (cond) _pass++;
        else { _fail++; Console.WriteLine("  FAIL: " + what); }
    }

    public static int Run()
    {
        LuaCases();
        CompileCases();
        Console.WriteLine($"{_pass} passed, {_fail} failed");
        return _fail == 0 ? 0 : 1;
    }

    // ---- Lua ----

    static string Types(string name) => name switch { "S.N" => "Integer", "S.A" or "S.B" => "Boolean", "S.T" => "String", _ => null };

    static void LuaCases()
    {
        Case("lua: a condition becomes an expression");
        {
            var r = SmkLua.Condition("Variable[\"S.A\"] == true and (Variable[\"S.B\"] == true) == false or Variable[\"S.N\"] ~= 2", Types);
            Ok(r.Ok && r.Code == "S.A == true && (S.B == true) == false || S.N != 2", "got: " + r.Code + " " + string.Join("; ", r.Problems));
            var n = SmkLua.Condition("not (Variable['S.A'] == true)", Types);
            Ok(n.Ok && n.Code == "!(S.A == true)", "not: " + n.Code + " " + string.Join("; ", n.Problems));
        }
        Case("lua: a condition it can't say exactly is refused");
        {
            var r = SmkLua.Condition("Variable[\"S.A\"] == ", Types);
            Ok(!r.Ok && r.Code == "", "broken: " + r.Code);
            var d = SmkLua.Condition("(Variable[\"S.N\"] or 5) > 2", Types);
            Ok(!d.Ok && d.Problems[0].Contains("default 5"), "a default the game doesn't use: " + string.Join("; ", d.Problems));
        }
        Case("lua: scripts");
        {
            var r = SmkLua.Script("Variable[\"S.N\"] = (Variable[\"S.N\"] or 0) + (2); Variable[\"S.A\"] = true", Types);
            Ok(r.Ok && r.Code == "S.N += 2;\nS.A = true;", "got: " + r.Code);
            var i = SmkLua.Script("if Variable[\"S.A\"] == true then Variable[\"S.N\"] = 1 else Variable[\"S.N\"] = 2 end", Types);
            Ok(i.Ok && i.Code == "if S.A == true then S.N = 1; else S.N = 2; end", "if: " + i.Code);
            var bad = SmkLua.Script("for i = 1, 3 do Variable[\"S.N\"] = i end; Variable[\"S.T\"] = \"x\"", Types);
            Ok(!bad.Ok && bad.Code == "S.T = \"x\";" && bad.Problems.Count == 1 && bad.Problems[0].StartsWith("left out"), "a loop is left out, the rest kept: " + bad.Code + " | " + string.Join("; ", bad.Problems));
        }
        Case("lua: a variable the game doesn't declare (a mod's registered one) keeps the code Lua");
        {
            var c = SmkLua.Condition("Variable[\"Mod.X\"] == 42 and not (Variable[\"S.A\"] == true) or Variable[\"S.N\"] ~= 2", Types);
            Ok(c.Ok && c.Code == "Variable[\"Mod.X\"] == 42 and not (Variable[\"S.A\"] == true) or Variable[\"S.N\"] ~= 2", "condition: " + c.Code + " " + string.Join("; ", c.Problems));
            var s = SmkLua.Script("Variable[\"Mod.X\"] = (Variable[\"Mod.X\"] or 0) + 1; if Variable[\"S.A\"] == true then Variable[\"Mod.T\"] = \"a\" .. \"b\" end", Types);
            Ok(s.Ok && s.Code == "Variable[\"Mod.X\"] = (Variable[\"Mod.X\"] or 0) + 1;\nif Variable[\"S.A\"] == true then Variable[\"Mod.T\"] = \"a\" .. \"b\"; end", "script: " + s.Code + " " + string.Join("; ", s.Problems));
            var d = SmkLua.Script("Variable[\"S.T\"] = \"a\" .. \"b\"", Types);
            Ok(!d.Ok && d.Code == "S.T = \"a\" + \"b\";", "declared only: still the game's form, \"..\" reported: " + d.Code);
        }
        Case("lua: letters and digits that are not ASCII are refused, in a text they are kept");
        {
            var c = SmkLua.Condition("Variable[\"S.N\"] > é", Types);
            Ok(!c.Ok && c.Problems.Any(p => p.Contains("é")), "a letter: " + string.Join("; ", c.Problems));
            var n = SmkLua.Condition("Variable[\"S.N\"] > \u0663", Types);
            Ok(!n.Ok, "a digit: " + string.Join("; ", n.Problems));
            var t = SmkLua.Script("Variable[\"S.T\"] = \"Günaydın\"", Types);
            Ok(t.Ok && t.Code == "S.T = \"Günaydın\";", "in a text: " + t.Code);
        }
        Case("lua: a text's line breaks and tabs");
        {
            var t = SmkLua.Script("Variable[\"S.T\"] = \"one\\ntwo\\tthree \\\"four\\\" \\\\n\"", Types);
            Ok(t.Ok && t.Code == "S.T = \"one\\ntwo\tthree \\\"four\\\" \\\\n\";", "got: " + t.Code);
        }
        Case("lua: sequences and text");
        {
            var s = SmkLua.Sequence("AddConversant(Minister); PlaySceneMusic(Tense); WaitForMessage(Continue); Continue()");
            Ok(s.Ok && s.Code == "AddConversant(\"Minister\"); PlayMusic(\"S_Tense\", \"S_Tense_Loop\");", "got: " + s.Code + " " + string.Join("; ", s.Problems));
            var u = SmkLua.Sequence("Camera(Closeup)");
            Ok(!u.Ok && u.Code == "", "an unknown command is reported: " + string.Join("; ", u.Problems));
            var t = SmkLua.Text("[em1]Hello[/em1] there");
            Ok(t.Ok && t.Code == "Hello there", "emphasis tags go: " + t.Code);
            var v = SmkLua.Text("Hi [var=Name]");
            Ok(!v.Ok, "a variable tag is reported");
        }
    }

    // ---- Compile and merge ----

    sealed class MemDb : IDatabaseTexts
    {
        public readonly Dictionary<string, string> T = new(StringComparer.Ordinal);
        public IEnumerable<string> Names => T.Keys.ToList();
        public bool Has(string file) => T.ContainsKey(file);
        public string Get(string file) => T[file];
        public void Set(string file, string json) => T[file] = json;
    }

    /// <summary>Top / X / A (Conv_A, StoryPack_X; its key "X/A") and Top / X / B (Conv_B).
    /// A: L1 (start) → L2 → menu [O1 "Yes", K1(S.A) → O2 "No"]; O1 → L3 → L5; O2 → L4 → L5; L5 ends A.
    /// F0, a fragment in A, holds L7 "Deep" (→ L5). B: M1 "Elsewhere".</summary>
    static MemDb Game()
    {
        string Line(string id, string sp, string text, string outs, string extra = "", string parent = "0xA0") =>
            $$"""{"Id": "{{id}}", "Parent": "{{parent}}", "Text": "{{text}}", "MenuText": "", "StageDirections": "", "Speaker": "{{sp}}", "Position": {"x": 10, "y": 0}, "OutputPins": [{"NextNodeIds": [{{outs}}]}]{{extra}}}""";
        var db = new MemDb();
        db.T["CharacterData"] = """
            {"items": [
              {"Id": "0xC1", "NameInDatabase": "Player", "StoryPacks": ["StoryPack_X"], "CharacterProperties": {"IsPlayer": true}},
              {"Id": "0xC2", "NameInDatabase": "Player_Italic", "StoryPacks": ["StoryPack_X"], "CharacterProperties": {"IsPlayer": true}},
              {"Id": "0xC4", "NameInDatabase": "Minister", "StoryPacks": [], "CharacterProperties": {"IsPlayer": false}}
            ]}
            """;
        db.T["FlowDialogueData"] = """
            {"items": [
              {"Id": "0xT0", "Parent": "", "DisplayName": "Top", "OutputPins": []},
              {"Id": "0xX0", "Parent": "0xT0", "DisplayName": "X", "OutputPins": []},
              {"Id": "0xA0", "Parent": "0xX0", "DisplayName": "A", "OutputPins": []},
              {"Id": "0xB0", "Parent": "0xX0", "DisplayName": "B", "OutputPins": []}
            ]}
            """;
        db.T["FlowDialogueFragmentData"] = "{\"items\": [" + string.Join(",\n",
            Line("0xL1", "0xC4", "Hello", "\"0xL2\"", ", \"IsStartNode\": true"),
            Line("0xL2", "0xC4", "Question?", "\"0xO1\", \"0xK1\""),
            Line("0xO1", "0xC1", "Yes", "\"0xL3\""),
            Line("0xO2", "0xC1", "No", "\"0xL4\""),
            Line("0xL3", "0xC4", "Good", "\"0xL5\""),
            Line("0xL4", "0xC4", "Bad", "\"0xL5\""),
            Line("0xL5", "0xC4", "Bye", "", ", \"IsExitNode\": true"),
            Line("0xL7", "0xC4", "Deep", "\"0xL5\"", parent: "0xF0"),
            Line("0xM1", "0xC4", "Elsewhere", "", ", \"IsStartNode\": true", parent: "0xB0")) + "]}";
        db.T["FlowConditionData"] = """{"items": [{"Id": "0xK1", "Parent": "0xA0", "Expression": "S.A", "OutputPins": [{"NextNodeIds": ["0xO2"]}, {"NextNodeIds": []}]}]}""";
        db.T["FlowFragmentData"] = """{"items": [{"Id": "0xF0", "Parent": "0xA0", "DisplayName": "Frag", "OutputPins": [{"NextNodeIds": []}]}]}""";
        db.T["FlowJumpData"] = """{"items": []}""";
        db.T["FlowInstructionData"] = """{"items": []}""";
        db.T["FlowHubData"] = """{"items": []}""";
        db.T["ConversationData"] = """
            {"items": [
              {"Id": "0x01", "NameInDatabase": "Conv_A", "StoryPacks": ["StoryPack_X"], "ConversationProperties": {"Title": "A", "Dialogue": "X/A"}},
              {"Id": "0x02", "NameInDatabase": "Conv_B", "StoryPacks": ["StoryPack_X"], "ConversationProperties": {"Title": "B", "Dialogue": "X/B"}}
            ]}
            """;
        db.T["DecisionData"] = """{"items": []}""";
        db.T["_Variables"] = """{"items": [{"name": "S.A", "type": "Boolean", "value": "False"}, {"name": "S.N", "type": "Integer", "value": "0"}]}""";
        db.T["_StoryPacks"] = """{"items": [{"NameInDatabase": "StoryPack_Main", "RootContainer": "0xT0", "VariableSets": ["S"]}, {"NameInDatabase": "StoryPack_X", "VariableSets": ["S"]}]}""";
        return db;
    }

    static JsonObject Node(MemDb db, string id)
    {
        foreach (var f in FlowItems.NodeFiles)
            if (db.T.TryGetValue(f, out var t))
                foreach (var it in JsonNode.Parse(t)!["items"]!.AsArray().OfType<JsonObject>())
                    if (it["Id"]?.GetValue<string>() == id) return it;
        return null;
    }
    static List<string> Out(MemDb db, string id, int pin = 0) =>
        Node(db, id)?["OutputPins"]?.AsArray().ElementAtOrDefault(pin)?["NextNodeIds"]?.AsArray().Select(x => x!.GetValue<string>()).ToList() ?? new();
    static string Outs(MemDb db, string id, int pin = 0) => string.Join(",", Out(db, id, pin));
    static string Text(MemDb db, string id) => Node(db, id)?["Text"]?.GetValue<string>();
    /// <summary>The new node whose text is <paramref name="text"/>.</summary>
    static string ByText(MemDb db, string text) =>
        JsonNode.Parse(db.T["FlowDialogueFragmentData"])!["items"]!.AsArray().OfType<JsonObject>().FirstOrDefault(o => o["Text"]?.GetValue<string>() == text)?["Id"]?.GetValue<string>();

    static readonly string Scratch = Path.Combine(Path.GetTempPath(), "smktest-" + Environment.ProcessId);

    /// <summary>Registers what <paramref name="register"/> does (as a mod), compiles it against the made-up game and merges it.</summary>
    static (MemDb db, SmkCompiled c, List<MergeRecord> recs) Run(string name, Action register, MemDb db = null)
    {
        SmkHost.Reset();
        register();
        ConversationRegistry.CloseRegistration();
        db ??= Game();
        var compiled = SmkCompile.Compile(db, a => ("testmod", "Test Mod"));
        var c = compiled.FirstOrDefault() ?? new SmkCompiled { MelonId = "testmod" };
        var mods = SmkCompile.Write(compiled, Path.Combine(Scratch, name));
        var recs = DatabaseMerger.Apply(db, mods, _ => { }, w => Console.WriteLine("  merge: " + w));
        foreach (var r in c.Refused) Console.WriteLine("  refused: " + r);
        foreach (var r in recs) foreach (var p in r.NotPlaced) Console.WriteLine("  not applied: " + p);
        foreach (var r in recs) if (r.Error != null) Console.WriteLine($"  merge error in {r.File}: {r.Error}");
        foreach (var r in recs) foreach (var p in r.Problems) Console.WriteLine($"  merge problem in {r.File}: {p}");
        return (db, c, recs);
    }

    static ConversationNodeHook Hook(string id, Mode m = Mode.Split, Prio p = Prio.Normal) => new(new ConversationNodeArticyIDSelector(id), m, p);
    static ConversationNodeSelector To(string id) => new ConversationNodeArticyIDSelector(id);
    static CharacterSelector Minister => new CharacterNameSelector("Minister");
    static bool AllApplied(List<MergeRecord> recs) => recs.All(r => r.Error == null && r.NotPlaced.Count == 0);

    static void CompileCases()
    {
        try { CompileCasesIn(); }
        finally { try { Directory.Delete(Scratch, true); } catch { } }
    }

    static void CompileCasesIn()
    {
        Case("compile: a split hook after a line goes on where the line went");
        {
            var (db, c, recs) = Run("split", () => new ConversationInjection("X/A")
                .AddNode(new ConversationNode("n1", "Inserted", [Hook("0xL1")], speakerSelector: Minister, luaScript: "Variable[\"S.N\"] = 3"))
                .Register());
            var n = ByText(db, "Inserted");
            Ok(AllApplied(recs) && c.Edits == 1, "applied");
            Ok(n != null && Out(db, "0xL1").Count == 1 && Node(db, Out(db, "0xL1")[0])?["Expression"]?.GetValue<string>() == "S.N = 3;", "L1 → the NPC's script first: " + Outs(db, "0xL1"));
            Ok(Outs(db, n) == "0xL2" && Node(db, n)?["Speaker"]?.GetValue<string>() == "0xC4", "then the line, then L2: " + Outs(db, n));
        }

        Case("compile: a story fragment two mods both make is the first one's, and the second is told");
        {
            SmkHost.Reset();
            // (any two assemblies: which mod a fragment is of goes by the assembly that made it)
            var a = typeof(SelfTest).Assembly; var b = typeof(SmkCompile).Assembly == a ? typeof(JsonNode).Assembly : typeof(SmkCompile).Assembly;
            lock (SmkHost.Constructed)
            {
                for (int i = 0; i < 3; i++) _ = new CustomDecisionFragment("Dec_Same", new StoryPackInfo("StoryPack_X"), "Token_X", "Title", "Desc", "Hub", "HubDesc");
                var made3 = SmkHost.Constructed.Select(x => x.fragment).ToList();
                SmkHost.Constructed.Clear();
                foreach (var (owner, f) in new[] { a, a, b }.Zip(made3)) SmkHost.Constructed.Add((owner, f));
            }
            var made = SmkCompile.Compile(Game(), m => m == a ? ("a", "Mod A") : ("b", "Mod B"));
            Ok(made.Single(c => c.MelonId == "a") is { Refused.Count: 0, Decisions: 1 }, "Mod A's, made twice (a field read again): one record, nothing to tell");
            var second = made.Single(c => c.MelonId == "b");
            var without = SmkCompile.Compile(Game(), m => m == a ? ("a", "Mod A") : ("b", "Mod B"), null, x => x != a);
            Ok(without.Count == 1 && without[0] is { MelonId: "b", Decisions: 1, Refused.Count: 0 }, "with Mod A switched off, Mod B's is the one");
            Ok(second.Decisions == 0 && second.Refused.Count == 1 && second.Refused[0].Contains("Dec_Same") && second.Refused[0].Contains("Mod A"), "Mod B is told: " + string.Join("; ", second.Refused));
            SmkHost.Reset();
        }

        Case("compile: a condition-gated player line on a menu becomes an option shown while its condition holds");
        {
            var (db, c, recs) = Run("option", () => new ConversationInjection("X/A")
                .AddNode(new ConversationNode("opt", "Maybe", [Hook("0xL2", Mode.ConditionGated, Prio.High)], [To("0xL5")], luaCondition: "Variable[\"S.N\"] > 1"))
                .Register());
            var q = ByText(db, "Maybe");
            Ok(AllApplied(recs), "applied");
            var menu = Out(db, "0xL2");
            Ok(menu.Count == 3 && menu[0] == "0xO1" && menu[1] == "0xK1", "the menu gets one more: " + string.Join(",", menu));
            var g = menu.ElementAtOrDefault(2);
            Ok(Node(db, g)?["Expression"]?.GetValue<string>() == "S.N > 1" && Outs(db, g) == q && Outs(db, g, 1) == "", "behind its condition, dropped when it fails");
            Ok(Node(db, q)?["Speaker"]?.GetValue<string>() == "0xC1" && Outs(db, q) == "0xL5", "said by the story's player, goes where the mod says: " + Outs(db, q));
        }

        Case("compile: a condition-gated hook on a condition is checked before it");
        {
            var (db, c, recs) = Run("gate", () => new ConversationInjection("X/A")
                .AddNode(new ConversationNode("hi", "High one", [Hook("0xK1", Mode.ConditionGated, Prio.High)], [To("0xO2")], Minister, luaCondition: "Variable[\"S.N\"] == 1"))
                .AddNode(new ConversationNode("lo", "Normal one", [Hook("0xK1", Mode.ConditionGated)], [To("0xO2")], Minister, luaCondition: "Variable[\"S.N\"] == 2"))
                .Register());
            Ok(AllApplied(recs), "applied");
            var first = Out(db, "0xL2").ElementAtOrDefault(1);
            Ok(Node(db, first)?["Expression"]?.GetValue<string>() == "S.N == 1", "the High hook is checked first: " + Node(db, first)?["Expression"]);
            var second = Out(db, first, 1).FirstOrDefault();
            Ok(Node(db, second)?["Expression"]?.GetValue<string>() == "S.N == 2" && Outs(db, second, 1) == "0xK1", "then the Normal one, then the game's condition");
            Ok(c.Notes.Any(n => n.Contains("Normal-priority")), "the Normal hook is noted");
        }

        Case("compile: an override hook on a line drops where it went");
        {
            var (db, c, recs) = Run("override", () => new ConversationInjection("X/A")
                .AddNode(new ConversationNode("ov", "Instead", [Hook("0xL3", Mode.Override)], [To("0xL4")], Minister))
                .Register());
            var n = ByText(db, "Instead");
            Ok(AllApplied(recs) && Outs(db, "0xL3") == n && Outs(db, n) == "0xL4", $"L3 → new → L4: {Outs(db, "0xL3")} / {Outs(db, n)}");
        }

        Case("compile: override nodes change a game line");
        {
            var (db, c, recs) = Run("replace", () => new ConversationInjection("X/A")
                .AddNode(new ConversationNode(To("0xL4"), "rw", text: "Worse", speakerSelector: new CharacterNameSelector("Player")))
                .Register());
            Ok(AllApplied(recs) && Text(db, "0xL4") == "Worse" && Node(db, "0xL4")?["Speaker"]?.GetValue<string>() == "0xC1", "text and speaker: " + Text(db, "0xL4"));
        }

        Case("compile: a game node elsewhere in the conversation is reached through a jump; one outside it is refused");
        {
            var (db, c, recs) = Run("jump", () => new ConversationInjection("X/A")
                .AddNode(new ConversationNode("j", "To the deep", [Hook("0xL1")], [To("0xL7")], Minister))
                .AddNode(new ConversationNode("x", "To B", [Hook("0xL3")], [To("0xM1")], Minister))
                .Register());
            var n = ByText(db, "To the deep");
            var jump = Out(db, n).FirstOrDefault();
            Ok(AllApplied(recs) && Node(db, jump)?["Target"]?.GetValue<string>() == "0xL7", "a jump to L7: " + Node(db, jump)?.ToJsonString());
            Ok(c.Refused.Count == 1 && c.Refused[0].Contains("0xM1") && ByText(db, "To B") == null, "the one into B is refused, nothing of it added: " + string.Join("; ", c.Refused));
        }

        Case("compile: a chain of the mod's own nodes, and a node hooked onto one of them");
        {
            var (db, c, recs) = Run("chain", () => new ConversationInjection("X/A")
                .AddNode(new ConversationNode("a", "First", [Hook("0xL3")], [new ConversationNodeModdedNameSelector("b")], Minister))
                .AddNode(new ConversationNode("b", "Second", nextNodes: [To("0xL5")], speakerSelector: Minister))
                .AddNode(new ConversationNode("c", "Extra", [new ConversationNodeHook(new ConversationNodeModdedNameSelector("b"), Mode.ConditionGated)], [To("0xL5")], Minister, luaCondition: "Variable[\"S.A\"] == true"))
                .Register());
            string a = ByText(db, "First"), b = ByText(db, "Second"), x = ByText(db, "Extra");
            Ok(AllApplied(recs) && Outs(db, "0xL3") == a && Outs(db, a) == b, "L3 → First → Second");
            var outs = Out(db, b);
            Ok(outs.Count == 2 && outs[0] == "0xL5" && Node(db, outs[1])?["Expression"]?.GetValue<string>() == "S.A == true" && Outs(db, outs[1]) == x, "Second → L5, or the gated Extra: " + string.Join(",", outs));
        }

        Case("compile: a registered conversation is a new dialogue with a start the mod's lines hook");
        {
            var (db, c, recs) = Run("custom", () =>
            {
                ConversationRegistry.RegisterConversation("New_Talk");
                new ConversationInjection("New_Talk")
                    .AddNode(new ConversationNode("s", "Welcome", [new ConversationNodeHook(new ConversationStartNodeSelector())], speakerSelector: Minister))
                    .Register();
            });
            var dlg = ArticyIDGenerator.GenerateArticyID("SMK conversation New_Talk");
            var start = ArticyIDGenerator.GenerateArticyID("SMK conversation start New_Talk");
            var w = ByText(db, "Welcome");
            Ok(AllApplied(recs) && Node(db, dlg)?["Parent"]?.GetValue<string>() == "0xT0" && Node(db, start)?["Parent"]?.GetValue<string>() == dlg, "dialogue and START added");
            // A split on a hub is a gate before it: the new line takes the start, then START goes on as before.
            Ok(Node(db, w)?["Parent"]?.GetValue<string>() == dlg && Node(db, w)?["IsStartNode"]?.GetValue<bool>() == true && Outs(db, w) == start, "Welcome starts it, inside it: " + Outs(db, w));
            Ok(db.T["ConversationData"].Contains(SmkCompile.ConversationRecordName("New_Talk")), "a conversation record for it");
        }

        Case("compile: a custom decision becomes a decision record");
        {
            CustomDecisionFragment d = null;
            var (db, c, recs) = Run("decision", () => d = new CustomDecisionFragment("Test_Decision", new StoryPackInfo("StoryPack_X"), "Token_X", "Title", "Desc", "Hub", "HubDesc"));
            var rec = JsonNode.Parse(db.T["DecisionData"])!["items"]!.AsArray().OfType<JsonObject>().FirstOrDefault(o => o["NameInDatabase"]?.GetValue<string>() == "Test_Decision");
            Ok(AllApplied(recs) && c.Decisions == 1 && rec != null, "added");
            Ok(rec?["Id"]?.GetValue<string>() == ArticyIDGenerator.GenerateArticyID("Test_Decision") && rec?["DecisionProperties"]?["Title"]?.GetValue<string>() == "Title"
                && rec?["AssignedTokenProperties"]?["AssignedToken"]?.GetValue<string>() == "Token_X" && rec?["StoryPacks"]?[0]?.GetValue<string>() == "StoryPack_X", "its id is SMK's, its fields the mod's: " + rec?.ToJsonString());
        }
    }
}
