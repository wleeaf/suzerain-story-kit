using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using SuzerainModdingKit;
using SuzerainModdingKit.Character;
using SuzerainModdingKit.Report;
using SuzerainModdingKit.StoryFragments;
using SuzerainModdingKit.StoryFragments.Bill;
using SuzerainModdingKit.StoryFragments.Conversation;
using SuzerainModdingKit.StoryFragments.Conversation.NodeSelectors;
using SuzerainModdingKit.StoryFragments.Decision;
using SuzerainModdingKit.Utils;
using HookMode = SuzerainModdingKit.StoryFragments.Conversation.ConversationNodeHook.HookMode;

namespace ModKit.Runtime;

/// <summary>One SMK mod's registrations as a story mod: game records and conversation edits, by file name.</summary>
public sealed class SmkCompiled
{
    public string MelonId, MelonName;
    /// <summary>Game file name (without .json) → its JSON ({"items": [...]}).</summary>
    public readonly SortedDictionary<string, string> Files = new(StringComparer.Ordinal);
    /// <summary>Things the stand-in did differently from SMK on 3.1, or left out, for the log and the load report.</summary>
    public readonly List<string> Notes = new();
    /// <summary>Registrations it could not turn into anything (with why).</summary>
    public readonly List<string> Refused = new();
    public int Decisions, Bills, Conversations, Reports, Edits, CustomConversations;
}

/// <summary>
/// What the SMK mods registered while they initialised, as ordinary story mods, before the game reads its database:
/// custom decisions, bills, conversation fragments and reports become records of the game (so the game shows them, saves
/// their state and restores it), and conversation injections become conversation edits (runtime/ConversationEdits.cs),
/// which the merge applies to the game's flow graph and reports. Read from the game's own data as it is before any mod;
/// what can't be compiled is refused with a reason, never half done.
///
/// How SMK's Dialogue System hooks map onto Suzerain 4.0's flow graph (P is the game node the hook names, N the mod's
/// node and the nodes it leads to):
///   Split: P → N → what followed P (after a line or an instruction); N → P (before a condition, hub or jump).
///   Override: P → N, P's way on is dropped (a line, an instruction); N in P's place (a condition, hub or jump).
///   ConditionGated, N a line of the player and P followed by a menu: N joins the menu, shown while its condition holds.
///   ConditionGated otherwise: P → (N's condition: N, else what followed P), or the same before a condition, hub or jump.
/// The Dialogue System took a condition-gated link of Normal or Low priority only when no link listed before it held;
/// Veins has no link priorities, so the stand-in takes it whenever its condition holds (noted in the report).
/// </summary>
public static class SmkCompile
{
    /// <summary>Folder (in StoryMods) of the compiled SMK mods; a dot folder, so discovery never loads it as a mod.</summary>
    public const string Folder = ".smk";

    static readonly JsonSerializerOptions Indented = StoryModJson.Indented;

    /// <summary>Conversation fragments whose dialogue the game doesn't have (left out at the merge; adding one fails as in SMK).</summary>
    public static readonly HashSet<string> MissingConversations = new(StringComparer.Ordinal);

    /// <summary>Compiles everything registered so far. <paramref name="melonOf"/> names the mod behind an assembly (id for
    /// files, name for people); a null assembly (not known) is "unknown".</summary>
    public static List<SmkCompiled> Compile(IDatabaseTexts db, Func<Assembly, (string id, string name)> melonOf, Action<string> log = null, Func<Assembly, bool> on = null)
    {
        // on: the mods that are switched on (null: all); what the others registered is left out.
        bool On(Assembly a) => a == null || on == null || on(a);
        MissingConversations.Clear();
        var byMelon = new Dictionary<string, SmkCompiled>(StringComparer.Ordinal);
        SmkCompiled For(Assembly a)
        {
            var (id, name) = a == null ? ("unknown", "an unknown mod") : melonOf(a);
            if (!byMelon.TryGetValue(id, out var c)) byMelon[id] = c = new SmkCompiled { MelonId = id, MelonName = name };
            return c;
        }

        // ---- Story fragments and reports ----
        List<(Assembly owner, object fragment)> constructed;
        lock (SmkHost.Constructed) constructed = SmkHost.Constructed.Where(x => On(x.owner)).ToList();
        var records = new Dictionary<string, Dictionary<string, JsonArray>>(StringComparer.Ordinal);
        var seen = new Dictionary<string, SmkCompiled>(StringComparer.Ordinal);
        foreach (var (owner, f) in constructed)
        {
            var c = For(owner);
            string name = f is CustomStoryFragmentData sf ? sf.Name : ((CustomReportData)f).Name;
            if (seen.TryGetValue(name, out var first))
            {
                // the same fragment made twice (a field read again): one record; another mod's of that name can't be told apart
                if (first != c) c.Refused.Add($"{name}: {first.MelonName} already has a story fragment or report of this name; left out");
                continue;
            }
            seen[name] = c;
            var (file, record) = Record(f, c.MelonName);
            if (file == null) { c.Refused.Add($"{name}: a kind of story fragment the stand-in doesn't know ({f.GetType().FullName})"); continue; }
            if (!records.TryGetValue(c.MelonId, out var files)) records[c.MelonId] = files = new(StringComparer.Ordinal);
            (files.TryGetValue(file, out var arr) ? arr : files[file] = new JsonArray()).Add(record);
            switch (file)
            {
                case "DecisionData": c.Decisions++; break;
                case "BillData": c.Bills++; break;
                case "ConversationData": c.Conversations++; break;
                case "ReportData": c.Reports++; break;
            }
        }

        // ---- Custom conversations and conversation injections ----
        var injections = ConversationRegistry.Injections.Where(i => !ConversationRegistry.Owners.TryGetValue(i, out var o) || On(o)).ToList();
        var customs = SmkHost.RegisteredConversations.Where(x => On(x.owner)).ToList();
        var fragments = constructed.Select(x => x.fragment).OfType<CustomConversationFragment>().ToList();
        if (injections.Count > 0 || customs.Count > 0 || fragments.Count > 0)
        {
            var graph = new Graph(db);
            foreach (var (owner, name) in customs)
            {
                var c = For(owner);
                CustomConversation(c, name, graph, records.TryGetValue(c.MelonId, out var r) ? r : records[c.MelonId] = new(StringComparer.Ordinal), constructed);
            }
            // A conversation fragment names a dialogue: the game's, or one a mod registered (SMK refused it when adding).
            foreach (var f in fragments)
            {
                if (graph.DialogueRoot(f.ConversationName) != null) continue;
                SmkHost.Owners.TryGetValue(f, out var owner);
                var c = For(owner);
                c.Refused.Add($"{f.Name}: its conversation '{f.ConversationName}' is not in the game");
                MissingConversations.Add(f.Name);
                if (records.TryGetValue(c.MelonId, out var files) && files.TryGetValue("ConversationData", out var arr))
                {
                    var rec = arr.OfType<JsonObject>().FirstOrDefault(o => ConversationEdits.Str(o, "NameInDatabase") == f.Name);
                    if (rec != null) { arr.Remove(rec); c.Conversations--; }
                }
            }
            var edits = new Dictionary<string, List<(int order, double key, JsonObject item)>>(StringComparer.Ordinal);
            int registration = 0;
            foreach (var inj in injections)
            {
                ConversationRegistry.Owners.TryGetValue(inj, out var owner);
                var c = For(owner);
                foreach (var (key, item) in new InjectionCompiler(c, inj, injections, graph).Compile())
                    (edits.TryGetValue(c.MelonId, out var l) ? l : edits[c.MelonId] = new()).Add((registration++, key, item));
            }
            foreach (var (melon, list) in edits)
            {
                var items = new JsonArray();
                foreach (var e in list.OrderBy(x => x.key).ThenBy(x => x.order)) items.Add(e.item);
                byMelon[melon].Files[ConversationEdits.FileName] = new JsonObject { ["items"] = items }.ToJsonString(Indented);
                byMelon[melon].Edits = items.Count;
            }
        }

        foreach (var (melon, files) in records)
            foreach (var (file, arr) in files)
                byMelon[melon].Files[file] = new JsonObject { ["items"] = arr }.ToJsonString(Indented);
        var result = byMelon.Values.OrderBy(c => c.MelonId, StringComparer.Ordinal).ToList();
        foreach (var c in result)
            log?.Invoke($"SMK {c.MelonName}: {c.Decisions} decision(s), {c.Bills} bill(s), {c.Conversations} conversation fragment(s), {c.Reports} report(s), " +
                $"{c.CustomConversations} new conversation(s), {c.Edits} conversation edit(s){(c.Refused.Count > 0 ? $", {c.Refused.Count} refused" : "")}.");
        return result;
    }

    /// <summary>
    /// SMK mods keep their fragments in static fields (EL: static readonly CustomDecisionFragment Data = new(...)), which
    /// .NET may set only when the field is first read, during play. Runs the static initialiser of every type of the mods
    /// that has such a field, so the fragments exist at the merge and become game records. A type that also has fields of
    /// the game's types (Il2Cpp…, UnityEngine…) is left alone: its initialiser could need the game and fail for the
    /// session; its fragments are added when the mod first uses them.
    /// </summary>
    public static void Harvest(IEnumerable<Assembly> mods, Action<string> log)
    {
        static bool Fragmentish(Type t)
        {
            if (t.IsArray) t = t.GetElementType();
            if (t.IsGenericType) t = t.GetGenericArguments().FirstOrDefault() ?? t;
            return typeof(CustomStoryFragmentData).IsAssignableFrom(t) || typeof(CustomReportData).IsAssignableFrom(t);
        }
        static bool Gamey(Type t)
        {
            var ns = (t.IsArray ? t.GetElementType() : t).Namespace ?? "";
            return ns.StartsWith("Il2Cpp", StringComparison.Ordinal) || ns.StartsWith("UnityEngine", StringComparison.Ordinal);
        }
        foreach (var a in mods)
        {
            Type[] types;
            try { types = a.GetTypes(); }
            catch (ReflectionTypeLoadException e) { types = e.Types.Where(t => t != null).ToArray(); }
            foreach (var t in types)
            {
                FieldInfo[] fields;
                try { fields = t.GetFields(BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly); }
                catch { continue; }
                if (!fields.Any(f => Fragmentish(f.FieldType))) continue;
                if (fields.Any(f => Gamey(f.FieldType))) { log?.Invoke($"SMK: {t.FullName} also holds game objects; its fragments are added when the mod uses them."); continue; }
                try { System.Runtime.CompilerServices.RuntimeHelpers.RunClassConstructor(t.TypeHandle); }
                catch (Exception e) { log?.Invoke($"SMK: {t.FullName}: its fragments couldn't be made at the start ({(e.InnerException ?? e).Message}); they are added when the mod uses them."); }
            }
        }
    }

    /// <summary>Writes each compiled SMK mod to StoryMods/.smk/&lt;id&gt;/ (mod.json, data/*.json) and returns them as story
    /// mods for the merge. Old folders of mods no longer there are removed.</summary>
    public static List<StoryMod> Write(List<SmkCompiled> compiled, string storyModsDir)
    {
        var root = Path.Combine(storyModsDir, Folder);
        Directory.CreateDirectory(root);
        var keep = new HashSet<string>(StringComparer.Ordinal);
        var mods = new List<StoryMod>();
        foreach (var c in compiled)
        {
            var safe = SafeName(c.MelonId);
            keep.Add(safe);
            var dir = Path.Combine(root, safe);
            var data = Path.Combine(dir, "data");
            if (Directory.Exists(data)) Directory.Delete(data, true);
            Directory.CreateDirectory(data);
            var m = new StoryMod { Id = "smk:" + c.MelonId, Name = c.MelonName + " (SMK)", Version = "smk", Dir = dir, Format = 1 };
            File.WriteAllText(Path.Combine(dir, "mod.json"), new JsonObject
            {
                ["id"] = m.Id, ["name"] = m.Name, ["version"] = m.Version, ["format"] = 1,
                ["description"] = "Written by the Story Kit at each start from what this Suzerain Modding Kit mod registered. Not a mod to edit: changes are overwritten.",
            }.ToJsonString(Indented));
            foreach (var (file, json) in c.Files)
            {
                var path = Path.Combine(data, file + ".json");
                File.WriteAllText(path, json);
                m.DataFiles[file] = path;
            }
            mods.Add(m);
        }
        foreach (var d in Directory.GetDirectories(root))
            if (!keep.Contains(Path.GetFileName(d))) { try { Directory.Delete(d, true); } catch { } }
        return mods;
    }

    internal static string SafeName(string id) => new string((id ?? "").Select(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_' or '.' ? ch : '_').ToArray()).TrimStart('.');

    /// <summary>The game record for a fragment SMK built: its file and JSON.</summary>
    internal static (string file, JsonObject record) Record(object f, string melonName)
    {
        JsonObject Common(string name, string pack, string token) => new()
        {
            ["Id"] = ArticyIDGenerator.GenerateArticyID(name),
            ["IsWIP"] = false,
            ["Notes"] = $"Suzerain Modding Kit mod {melonName}",
            ["StoryPacks"] = new JsonArray(pack),
            ["NameInDatabase"] = name,
            ["TagsProperties"] = new JsonObject { ["Tags"] = "" },
            ["AssignedTokenProperties"] = new JsonObject { ["AssignedToken"] = token },
        };
        JsonObject Fragment() => new()
        {
            ["IsDone"] = false, ["StoryFragmentCondition"] = "", ["OnStoryFragmentEndInstruction"] = "", ["OnStoryFragmentBeginInstruction"] = "",
        };
        switch (f)
        {
            case CustomDecisionFragment d:
            {
                var o = Common(d.Name, d.StoryPack.StoryPackName, d.AssignedTokenName);
                o["DecisionProperties"] = new JsonObject
                {
                    ["Title"] = d.Title, ["Options"] = new JsonArray(), ["HubTitle"] = d.HubTitle, ["Description"] = d.Description, ["HubDescription"] = d.HubDescription,
                };
                o["StoryFragmentProperties"] = Fragment();
                o["Path"] = "SMK/Decisions";
                return ("DecisionData", o);
            }
            case CustomBillFragment b:
            {
                var o = Common(b.Name, b.StoryPack.StoryPackName, b.AssignedTokenName);
                o["BillProperties"] = new JsonObject
                {
                    ["Title"] = b.Title, ["HubTitle"] = b.HubTitle, ["Description"] = b.Description, ["SignVariables"] = "", ["VetoVariables"] = "",
                    ["HubDescription"] = b.HubDescription, ["IsVetoDisabledCondition"] = b.VetoDisabledCondition(null),
                };
                o["StoryFragmentProperties"] = Fragment();
                o["Path"] = "SMK/Bills";
                return ("BillData", o);
            }
            case CustomConversationFragment cf:
            {
                var o = Common(cf.Name, cf.StoryPack.StoryPackName, cf.AssignedTokenName);
                o["ConversationProperties"] = new JsonObject
                {
                    ["Title"] = cf.HubTitle, ["Dialogue"] = cf.ConversationName, ["Subtitle"] = cf.HubDescription, ["IsOnStart"] = false, ["TypeString"] = cf.Type.ToString(),
                };
                o["StoryFragmentProperties"] = Fragment();
                o["Path"] = "SMK/Conversations";
                return ("ConversationData", o);
            }
            case CustomReportData r:
            {
                var o = Common(r.Name, r.StoryPack.StoryPackName, r.AssignedTokenName);
                o["ReportProperties"] = new JsonObject
                {
                    ["Title"] = r.Title, ["IsDone"] = false, ["TurnNo"] = 0, ["TypeString"] = "Default", ["Description"] = r.Description,
                    ["IsEnabledVariable"] = "", ["IsNotificationActive"] = false,
                };
                o["Path"] = "SMK/Reports";
                return ("ReportData", o);
            }
        }
        return (null, null);
    }

    /// <summary>A conversation SMK registered (ConversationRegistry.RegisterConversation): a new dialogue of the game, its
    /// key the name, with a start hub that injections hook through ConversationStartNodeSelector; and a conversation
    /// record for the edits to name, unless the mod made a conversation fragment for it.</summary>
    static void CustomConversation(SmkCompiled c, string name, Graph g, Dictionary<string, JsonArray> files, List<(Assembly owner, object fragment)> constructed)
    {
        if (g.DialogueRoot(name) != null) { c.Notes.Add($"conversation {name}: the game already has a dialogue by that name; injections go into the game's"); return; }
        var root = g.MainRoot;
        if (root == null) { c.Refused.Add($"conversation {name}: the game's story root couldn't be found"); return; }
        string dlg = ArticyIDGenerator.GenerateArticyID("SMK conversation " + name), start = ArticyIDGenerator.GenerateArticyID("SMK conversation start " + name);
        JsonArray Arr(string file) => files.TryGetValue(file, out var a) ? a : files[file] = new JsonArray();
        var dn = Node(dlg, root, new JsonArray(), extra: new() { ["DisplayName"] = name, ["Text"] = $"A conversation of the Suzerain Modding Kit mod {c.MelonName}." });
        var hub = Node(start, dlg, new JsonArray(), extra: new() { ["DisplayName"] = "START", ["IsStartNode"] = true });
        Arr("FlowDialogueData").Add(dn);
        Arr("FlowHubData").Add(hub);
        // The compiler reads the new nodes as the edits will find them after the merge.
        g.Store.Add("FlowDialogue", (JsonObject)JsonNode.Parse(dn.ToJsonString()));
        g.Store.Add("FlowHub", (JsonObject)JsonNode.Parse(hub.ToJsonString()));
        var fragment = constructed.Select(x => x.fragment).OfType<CustomConversationFragment>().FirstOrDefault(f => f.ConversationName == name);
        g.AddCustom(name, dlg, start, fragment?.Name ?? ConversationRecordName(name));
        if (fragment == null)
        {
            var o = new JsonObject
            {
                ["Id"] = ArticyIDGenerator.GenerateArticyID("SMK conversation record " + name), ["IsWIP"] = false, ["Notes"] = $"Suzerain Modding Kit mod {c.MelonName}",
                ["StoryPacks"] = new JsonArray("StoryPack_Main", "StoryPack_Rizia"), ["NameInDatabase"] = ConversationRecordName(name),
                ["TagsProperties"] = new JsonObject { ["Tags"] = "" },
                ["ConversationProperties"] = new JsonObject { ["Title"] = name, ["Dialogue"] = name, ["Subtitle"] = "", ["IsOnStart"] = false, ["TypeString"] = "Administration" },
                ["AssignedTokenProperties"] = new JsonObject { ["AssignedToken"] = "" },
                ["StoryFragmentProperties"] = new JsonObject { ["IsDone"] = false, ["StoryFragmentCondition"] = "", ["OnStoryFragmentEndInstruction"] = "", ["OnStoryFragmentBeginInstruction"] = "" },
                ["Path"] = "SMK/Conversations",
            };
            Arr("ConversationData").Add(o);
        }
        c.CustomConversations++;
    }

    internal static string ConversationRecordName(string dialogue) => "SMK_Conversation_" + ArticyIDGenerator.GenerateArticyID(dialogue)[2..];

    static JsonObject Node(string id, string parent, JsonArray next, Dictionary<string, JsonNode> extra = null)
    {
        var o = new JsonObject
        {
            ["Id"] = id, ["Parent"] = parent, ["ZIndex"] = 1.0, ["Color"] = new JsonObject { ["r"] = 0.78, ["g"] = 0.89, ["b"] = 0.91 }, ["Text"] = "",
            ["Position"] = new JsonObject { ["x"] = 0.0, ["y"] = 0.0 }, ["Size"] = new JsonObject { ["w"] = 225.0, ["h"] = 150.0 },
            ["OutputPins"] = new JsonArray(new JsonObject { ["NextNodeIds"] = next }), ["IsStartNode"] = false, ["IsExitNode"] = false,
        };
        if (extra != null) foreach (var (k, v) in extra) o[k] = v;
        return o;
    }

    /// <summary>The game's flow graph and records, as the compiler reads them.</summary>
    internal sealed class Graph
    {
        public readonly ConversationEdits.FlowStore Store;
        public readonly ConversationEdits.World World;
        readonly IDatabaseTexts _db;
        readonly Dictionary<string, string> _custom = new(StringComparer.Ordinal), _customStart = new(StringComparer.Ordinal);
        /// <summary>A registered conversation's record name (the mod's conversation fragment, or the stand-in's own) and
        /// back to its dialogue container.</summary>
        readonly Dictionary<string, string> _customRecord = new(StringComparer.Ordinal), _customRoot = new(StringComparer.Ordinal);
        Dictionary<string, string> _varTypes;
        readonly (Dictionary<string, string> byPath, Dictionary<string, string> byName) _paths;
        HashSet<string> _players;

        public Graph(IDatabaseTexts db)
        {
            _db = db;
            Store = new ConversationEdits.FlowStore(db);
            World = new ConversationEdits.World(db, Store);
            _paths = Store.DialoguePaths();
        }

        public void AddCustom(string name, string dialogue, string start, string record)
        {
            _custom[name] = dialogue; _customStart[dialogue] = start; _customRecord[name] = record; _customRoot[record] = dialogue;
        }
        public bool IsCustom(string dialogue) => _customStart.ContainsKey(dialogue ?? "");
        public string CustomStart(string dialogue) => _customStart.TryGetValue(dialogue, out var s) ? s : null;

        /// <summary>A dialogue's container by its key (the 3.1 conversation title).</summary>
        public string DialogueRoot(string key) =>
            key == null ? null : _custom.TryGetValue(key, out var c) ? c : _paths.byPath.TryGetValue(key, out var r) ? r : null;

        /// <summary>The story root (StoryPack_Main's RootContainer), where new dialogues go.</summary>
        public string MainRoot
        {
            get
            {
                if (!_db.Has("_StoryPacks")) return null;
                var packs = JsonNode.Parse(_db.Get("_StoryPacks"))?["items"] as JsonArray;
                var main = packs?.OfType<JsonObject>().FirstOrDefault(p => ConversationEdits.Str(p, "NameInDatabase") == "StoryPack_Main");
                return ConversationEdits.Str(main, "RootContainer");
            }
        }

        /// <summary>The conversation record whose dialogue holds the node, preferring the dialogue <paramref name="key"/>.</summary>
        public string ConversationOf(string node, string key)
        {
            var root = key != null ? DialogueRoot(key) : null;
            if (root != null && (Store.IsInside(node, root) || node == root))
            {
                var named = World.Conversations.FirstOrDefault(c => c.root == root && !c.name.StartsWith("$", StringComparison.Ordinal));
                if (named != null) return named.name;
                if (_customRecord.TryGetValue(key, out var rec)) return rec;
            }
            return World.Conversations.Where(c => c.root != null && Store.IsInside(node, c.root)).OrderBy(c => c.name.StartsWith("$", StringComparison.Ordinal) ? 1 : 0).ThenBy(c => c.name, StringComparer.Ordinal).Select(c => c.name).FirstOrDefault();
        }

        public string RootOf(string conversation) => World.Conversation(conversation)?.root ?? (_customRoot.TryGetValue(conversation, out var d) ? d : null);

        /// <summary>The start node of a dialogue (its IsStartNode child, else the first by position).</summary>
        public string StartOf(string root)
        {
            if (root == null) return null;
            if (CustomStart(root) is string s) return s;
            var kids = Store.Children(root).Where(id => Store.TypeOf(id) != "FlowComment").ToList();
            return kids.FirstOrDefault(id => ConversationEdits.Bool(Store.Get(id), "IsStartNode"))
                ?? kids.OrderBy(id => Store.PositionOf(id).y).ThenBy(id => Store.PositionOf(id).x).FirstOrDefault();
        }

        public bool IsPlayerCharacter(string id)
        {
            if (_players == null)
            {
                _players = new HashSet<string>(StringComparer.Ordinal);
                if (_db.Has("CharacterData"))
                    FlowItems.Each(MergeDb.Utf8Of(_db, "CharacterData"), x =>
                    {
                        if (x.TryGetProperty("CharacterProperties", out var cp) && FlowItems.True(cp, "IsPlayer") && FlowItems.Str(x, "Id") is string i) _players.Add(i);
                    });
            }
            return id != null && _players.Contains(id);
        }

        /// <summary>A declared variable's type (Boolean, Integer, Float, String), or null.</summary>
        public string VarType(string name)
        {
            if (_varTypes == null)
            {
                _varTypes = new(StringComparer.Ordinal);
                if (_db.Has("_Variables"))
                    FlowItems.Each(MergeDb.Utf8Of(_db, "_Variables"), x =>
                    {
                        if (FlowItems.Str(x, "name") is string n) _varTypes[n] = FlowItems.Str(x, "type");
                    });
            }
            return _varTypes.TryGetValue(name, out var t) ? t : null;
        }
    }

    /// <summary>One injection's nodes as edits.</summary>
    sealed class InjectionCompiler
    {
        readonly SmkCompiled _c;
        readonly ConversationInjection _inj;
        readonly List<ConversationInjection> _all;
        readonly Graph _g;

        public InjectionCompiler(SmkCompiled c, ConversationInjection inj, List<ConversationInjection> all, Graph g) { _c = c; _inj = inj; _all = all; _g = g; }

        sealed class Refuse : Exception { public Refuse(string m) : base(m) { } }

        /// <summary>The edits, each with its sort key (see <see cref="SmkCompile.Compile"/>): edits on one anchor apply in
        /// an order that gives SMK's precedence (a High hook is checked before a Normal one).</summary>
        public List<(double key, JsonObject item)> Compile()
        {
            var list = new List<(double, JsonObject)>();
            var title = _inj.ConversationTitle;
            if (_g.DialogueRoot(title) == null) { _c.Refused.Add($"injection into {title}: the game has no conversation by that name"); return list; }
            foreach (var n in _inj.Nodes)
            {
                if (n.IsOverride)
                {
                    try { list.AddRange(Override(n).Select(i => (0.0, i))); }
                    catch (Refuse r) { _c.Refused.Add($"{title}: override {n.Name}: {r.Message}"); }
                    continue;
                }
                for (int h = 0; h < n.Hooks.Count; h++)
                {
                    var hook = n.Hooks[h];
                    if (hook.Selector is ConversationNodeModdedNameSelector) continue;   // folded into the node it hooks (Successors)
                    try { list.Add(Hook(n, h, hook)); }
                    catch (Refuse r) { _c.Refused.Add($"{title}: {n.Name}, hook {h + 1} ({hook.Mode}): {r.Message}"); }
                }
            }
            return list;
        }

        // ---- Selectors ----

        /// <summary>A selector as a game node id (or a node of a registered conversation).</summary>
        string GameNode(ConversationNodeSelector sel, out string conversationName)
        {
            conversationName = null;
            switch (sel)
            {
                case ConversationNodeArticyIDSelector a:
                    conversationName = a.ConversationName;
                    if (_g.Store.Get(a.ArticyID) == null) throw new Refuse($"node {a.ArticyID} is not in the game");
                    if (a.ConversationName == null)
                    {
                        // SMK looked in the injection's own conversation.
                        var root = _g.DialogueRoot(_inj.ConversationTitle);
                        if (root != null && !_g.Store.IsInside(a.ArticyID, root)) throw new Refuse($"node {a.ArticyID} is not part of {_inj.ConversationTitle}");
                    }
                    return a.ArticyID;
                case ConversationStartNodeSelector s:
                    conversationName = s.ConversationName;
                    var r = _g.DialogueRoot(s.ConversationName ?? _inj.ConversationTitle) ?? throw new Refuse($"the game has no conversation {s.ConversationName}");
                    return _g.StartOf(r) ?? throw new Refuse($"{s.ConversationName ?? _inj.ConversationTitle} has no start");
                case ConversationNodeModdedNameSelector:
                    throw new InvalidOperationException();
                default:
                {
                    // A mod's own selector: what it names, through the stand-in's DialogueEntry.
                    StoryKit.Legacy.DialogueSystem.DialogueEntry e;
                    try { e = sel.Resolve(new StoryKit.Legacy.DialogueSystem.Conversation(_inj.ConversationTitle)); }
                    catch (Exception x) { throw new Refuse($"its own selector {sel.GetType().Name} failed: {x.Message}"); }
                    if (e == null) throw new Refuse($"its own selector {sel.GetType().Name} names nothing");
                    if (e.ArticyId != null) return GameNode(new ConversationNodeArticyIDSelector(e.ArticyId, e.ConversationTitle), out conversationName);
                    if (e.IsStart) return GameNode(new ConversationStartNodeSelector(e.ConversationTitle), out conversationName);
                    throw new Refuse($"its own selector {sel.GetType().Name} names a node the stand-in can't find");
                }
            }
        }

        /// <summary>A node a modded-name selector names: in this conversation's injections (this one first).</summary>
        ConversationNode Modded(ConversationNodeModdedNameSelector s)
        {
            var conv = s.ConversationName ?? _inj.ConversationTitle;
            return _inj.Nodes.FirstOrDefault(n => !n.IsOverride && n.Name == s.Name && conv == _inj.ConversationTitle)
                ?? _all.Where(i => i.ConversationTitle == conv).SelectMany(i => i.Nodes).FirstOrDefault(n => !n.IsOverride && n.Name == s.Name)
                ?? throw new Refuse($"it leads to the mod's node '{s.Name}', which no injection into {conv} has");
        }

        /// <summary>Mod nodes that hook another mod node (a modded-name selector as the hook).</summary>
        IEnumerable<(ConversationNode node, ConversationNodeHook hook)> HooksOn(ConversationNode target)
        {
            foreach (var n in _all.Where(i => i.ConversationTitle == _inj.ConversationTitle).SelectMany(i => i.Nodes))
                foreach (var h in n.Hooks)
                    if (h.Selector is ConversationNodeModdedNameSelector m && m.Name == target.Name) yield return (n, h);
        }

        // ---- One hook ----

        (double key, JsonObject item) Hook(ConversationNode n, int index, ConversationNodeHook hook)
        {
            var p = GameNode(hook.Selector, out var selConv);
            var conv = _g.ConversationOf(p, _inj.ConversationTitle) ?? throw new Refuse($"node {p} is in no conversation of the game");
            var type = _g.Store.TypeOf(p);
            bool flowStep = type is "FlowCondition" or "FlowHub" or "FlowJump";
            var e = new Emit(this, $"{_c.MelonId}|{n.Name}|{index}", conv);
            bool option = IsPlayerLine(n);
            string op, anchor = p, end, falsePin;
            bool after = false;
            switch (hook.Mode)
            {
                case HookMode.Split:
                    (op, end) = flowStep ? ("gate", "$anchor") : ("insertAfter", "$next");
                    falsePin = null;   // the Dialogue System ended the conversation when the only way on didn't hold
                    if (n.LuaCondition is { Length: > 0 }) _c.Notes.Add($"{n.Name}: a split hook whose node has a condition ends the conversation where the condition doesn't hold, as on 3.1");
                    break;
                case HookMode.Override:
                    op = flowStep ? "gate" : "insertAfter"; end = null;
                    falsePin = null;
                    break;
                default:
                {
                    var holder = MenuHolder(p);
                    if (option && holder != null)
                    {
                        op = "addOption"; after = true; anchor = holder; end = null; falsePin = null;
                    }
                    else
                    {
                        op = flowStep ? "gate" : "insertAfter"; end = null; falsePin = flowStep ? "$anchor" : "$next";
                        if (hook.Priority != ConversationNodeHook.HookPriority.High)
                            _c.Notes.Add($"{n.Name}: a {hook.Priority}-priority condition-gated hook is taken whenever its condition holds (3.1 took it only when no earlier way on held)");
                    }
                    break;
                }
            }
            if (type == "FlowJump" && op == "insertAfter") throw new Refuse("lines can't follow a jump");
            e.Parent = ConversationEdits.Str(_g.Store.Get(anchor), "Parent") ?? "";
            var entry = e.Unit(n, end, falsePin, hookEntry: true, option: op == "addOption");
            var item = new JsonObject
            {
                ["id"] = $"smk:{_c.MelonId}:{n.Name}#{index + 1}",
                ["op"] = op,
                ["conversation"] = conv,
                ["anchor"] = anchor,
                ["expect"] = Fingerprint.Node(_g.Store.TypeOf(anchor), _g.Store.Get(anchor)),
            };
            if (after) item["after"] = true;
            item["entry"] = entry;
            item["nodes"] = e.Nodes;
            if (e.Links.Count > 0) item["links"] = new JsonArray(e.Links.Select(l => (JsonNode)new JsonObject { ["id"] = l, ["expect"] = Fingerprint.Node(_g.Store.TypeOf(l), _g.Store.Get(l)) }).ToArray());
            int pr = (int)hook.Priority;
            // Gates apply High first (the first gate is checked first); insertAfter and options apply High last (the last
            // insertAfter is checked first; options keep the mod's order).
            double key = op == "gate" ? 10 - pr : 10 + pr;
            return (key, item);
        }

        /// <summary>The node whose output lists P's menu, if P is followed by a menu: P, or the hub right after it.</summary>
        string MenuHolder(string p)
        {
            var type = _g.Store.TypeOf(p);
            if (type == "FlowJump") return null;
            var holder = p;
            for (int guard = 0; guard < 4; guard++)
            {
                var pins = ConversationEdits.Pins(_g.Store.Get(holder));
                var next = pins.Count > 0 ? ConversationEdits.Ids(pins[0] as JsonObject) : new List<string>();
                if (next.Count == 1 && _g.Store.TypeOf(next[0]) is "FlowHub" or "FlowConnector"
                    && ConversationEdits.Str(_g.Store.Get(next[0]), "Parent") == ConversationEdits.Str(_g.Store.Get(p), "Parent"))
                { holder = next[0]; continue; }
                break;
            }
            var lines = _g.Store.Gather(holder, 0);
            return lines.Any(l => _g.IsPlayerCharacter(ConversationEdits.Str(_g.Store.Get(l), "Speaker"))) ? holder : null;
        }

        bool IsPlayerLine(ConversationNode n)
        {
            if (n.SpeakerSelector == null) return true;   // SMK's default speaker: the conversation's actor, the player
            return n.SpeakerSelector is CharacterNameSelector c && _g.IsPlayerCharacter(_g.World.CharacterId(c.CharacterName));
        }

        string Speaker(ConversationNode n)
        {
            if (n.SpeakerSelector == null) return "$player";
            if (n.SpeakerSelector is CharacterNameSelector c)
            {
                var id = _g.World.CharacterId(c.CharacterName) ?? throw new Refuse($"{n.Name} is spoken by '{c.CharacterName}', who is not a character of the game");
                // A player character: the story's own (the merge picks Sordland's or Rizia's player for the conversation).
                if (_g.IsPlayerCharacter(id)) return c.CharacterName.EndsWith("_Italic", StringComparison.Ordinal) ? "$action" : "$player";
                return id;
            }
            throw new Refuse($"{n.Name} names its speaker with its own selector ({n.SpeakerSelector.GetType().Name}), which the stand-in can't resolve");
        }

        // ---- Override nodes ----

        IEnumerable<JsonObject> Override(ConversationNode n)
        {
            var x = GameNode(n.OverrideTarget, out _);
            var conv = _g.ConversationOf(x, _inj.ConversationTitle) ?? throw new Refuse($"node {x} is in no conversation of the game");
            var type = _g.Store.TypeOf(x);
            var node = _g.Store.Get(x);
            string expect = Fingerprint.Node(type, node);
            var items = new List<JsonObject>();
            JsonObject Item(string op, string suffix) => new() { ["id"] = $"smk:{_c.MelonId}:{n.Name}:{suffix}", ["op"] = op, ["conversation"] = conv, ["anchor"] = x, ["expect"] = expect };
            if (n.Text != null || n.MenuText != null || n.SpeakerSelector != null)
            {
                if (type != "FlowDialogueFragment") throw new Refuse($"it changes the text of {x}, which is not a line");
                var it = Item("replaceText", "text");
                var t = SmkLua.Text(n.Text ?? ConversationEdits.Str(node, "Text") ?? "");
                foreach (var pr in t.Problems) _c.Notes.Add($"{n.Name}: {pr}");
                it["text"] = t.Code;
                if (n.MenuText != null) it["menuText"] = SmkLua.Text(n.MenuText).Code;
                if (n.SpeakerSelector != null) it["speaker"] = Speaker(n);
                items.Add(it);
            }
            if (n.Sequence != null)
            {
                if (type != "FlowDialogueFragment") throw new Refuse($"it changes the sequence of {x}, which is not a line");
                var s = SmkLua.Sequence(n.Sequence);
                foreach (var pr in s.Problems) _c.Notes.Add($"{n.Name}: {pr}");
                var it = Item("setCode", "sequence");
                it["field"] = "StageDirections"; it["mode"] = "set"; it["expression"] = s.Code;
                items.Add(it);
            }
            if (n.LuaCondition != null)
            {
                var cond = Condition(n);
                var e = new Emit(this, $"{_c.MelonId}|{n.Name}|override", conv) { Parent = ConversationEdits.Str(node, "Parent") ?? "" };
                var id = e.Add("FlowCondition", "cond", new JsonObject { ["Expression"] = cond.Length > 0 ? cond : "true" }, new JsonArray(new JsonObject { ["NextNodeIds"] = new JsonArray("$anchor") }, new JsonObject { ["NextNodeIds"] = new JsonArray() }));
                var it = Item("gate", "condition"); it["entry"] = id; it["nodes"] = e.Nodes;
                items.Add(it);
            }
            if (n.LuaScript != null)
            {
                if (type == "FlowJump") throw new Refuse($"it gives {x}, a jump, a script");
                var s = SmkLua.Script(n.LuaScript, _g.VarType);
                foreach (var pr in s.Problems) _c.Notes.Add($"{n.Name}: {pr}");
                _c.Notes.Add($"{n.Name}: its script runs after {x} as well as what the game does there (4.0 keeps scripts in their own nodes)");
                if (s.Code.Length > 0)
                {
                    var e = new Emit(this, $"{_c.MelonId}|{n.Name}|override", conv) { Parent = ConversationEdits.Str(node, "Parent") ?? "" };
                    var id = e.Add("FlowInstruction", "script", new JsonObject { ["Expression"] = s.Code }, new JsonArray(new JsonObject { ["NextNodeIds"] = new JsonArray("$next") }));
                    var it = Item("addChanges", "script"); it["entry"] = id; it["nodes"] = e.Nodes;
                    items.Add(it);
                }
            }
            return items;
        }

        string Condition(ConversationNode n)
        {
            var r = SmkLua.Condition(n.LuaCondition, _g.VarType);
            if (!r.Ok) throw new Refuse($"its condition can't be said exactly in 4.0 ({string.Join("; ", r.Problems)}): {n.LuaCondition}");
            return r.Code;
        }

        /// <summary>The new nodes of one edit: SMK nodes become conditions, instructions and lines beside the anchor.</summary>
        sealed class Emit
        {
            readonly InjectionCompiler _ic;
            readonly string _seed, _conv;
            public string Parent;
            public readonly JsonArray Nodes = new();
            public readonly List<string> Links = new();
            readonly Dictionary<ConversationNode, string> _entries = new(ReferenceEqualityComparer.Instance);
            readonly HashSet<string> _ids = new(StringComparer.Ordinal);
            int _row;

            public Emit(InjectionCompiler ic, string seed, string conv) { _ic = ic; _seed = seed; _conv = conv; }

            public string Add(string type, string role, JsonObject fields, JsonArray pins)
            {
                var id = ArticyIDGenerator.GenerateArticyID($"{_seed}|{role}");
                for (int k = 1; !_ids.Add(id) || _ic._g.Store.Get(id) != null; k++) id = ArticyIDGenerator.GenerateArticyID($"{_seed}|{role}|{k}");
                var o = new JsonObject { ["$type"] = type, ["Id"] = id, ["Position"] = new JsonObject { ["x"] = 0, ["y"] = 400 * _row++ }, ["OutputPins"] = pins };
                foreach (var (k, v) in fields) o[k] = v == null ? null : JsonNode.Parse(v.ToJsonString());
                if (type is "FlowCondition" or "FlowInstruction") o["DisplayName"] = (ConversationEdits.Str(o, "Expression") ?? "").Split('\n')[0];
                Nodes.Add(o);
                return id;
            }

            static JsonArray Pin(IEnumerable<string> ids) => new(new JsonObject { ["NextNodeIds"] = new JsonArray(ids.Select(i => (JsonNode)i).ToArray()) });

            /// <summary>A mod node as flow nodes; returns the first. <paramref name="end"/>: where the chain goes when the
            /// mod gives no next node ("$next", "$anchor", or null: the conversation ends there, as on 3.1).</summary>
            public string Unit(ConversationNode n, string end, string falsePin, bool hookEntry, bool option)
            {
                if (_entries.TryGetValue(n, out var known)) return known;
                bool player = _ic.IsPlayerLine(n);
                var role = n.Name;
                var cond = n.LuaCondition is { Length: > 0 } ? _ic.Condition(n) : "";
                var script = SmkLua.Script(n.LuaScript, _ic._g.VarType);
                foreach (var pr in script.Problems) _ic._c.Notes.Add($"{n.Name}: {pr}");
                bool hasLine = !string.IsNullOrEmpty(n.Text) || !string.IsNullOrEmpty(n.MenuText);
                string speaker = hasLine ? _ic.Speaker(n) : null;
                var text = SmkLua.Text(n.Text ?? "");
                foreach (var pr in text.Problems) _ic._c.Notes.Add($"{n.Name}: {pr}");
                var seq = SmkLua.Sequence(n.Sequence);
                foreach (var pr in seq.Problems) _ic._c.Notes.Add($"{n.Name}: {pr}");
                if (!hasLine && seq.Code.Length > 0) _ic._c.Notes.Add($"{n.Name}: has a sequence but no line; 4.0 plays stage directions only with a line, so it is left out");

                // The parts, in the order the game runs them: an NPC's script before its line, a player's after the choice.
                var parts = new List<(string type, string role, JsonObject fields)>();
                if (cond.Length > 0) parts.Add(("FlowCondition", role + "|if", new JsonObject { ["Expression"] = cond }));
                var line = hasLine ? ("FlowDialogueFragment", role + "|line", new JsonObject
                {
                    ["Text"] = text.Code,
                    ["MenuText"] = n.MenuText != null ? SmkLua.Text(n.MenuText).Code : player ? text.Code : "",
                    ["StageDirections"] = seq.Code,
                    ["Speaker"] = speaker,
                }) : default;
                var instr = script.Code.Length > 0 ? ("FlowInstruction", role + "|do", new JsonObject { ["Expression"] = script.Code }) : default;
                if (player) { if (hasLine) parts.Add(line); if (instr.Item1 != null) parts.Add(instr); }
                else { if (instr.Item1 != null) parts.Add(instr); if (hasLine) parts.Add(line); }
                if (parts.Count == 0) parts.Add(("FlowHub", role + "|pass", new JsonObject { ["DisplayName"] = n.Name }));

                // Ids first (the chain may lead back to this node), then the links.
                var ids = new List<string>();
                var created = new List<JsonObject>();
                foreach (var (type, r, fields) in parts)
                {
                    var id = Add(type, r, fields, new JsonArray());
                    ids.Add(id);
                    created.Add((JsonObject)Nodes[^1]);
                }
                _entries[n] = ids[0];
                if (option && hasLine) created[parts.FindIndex(x => x.type == "FlowDialogueFragment")]["$option"] = true;

                var after = Successors(n, end);
                for (int i = 0; i < parts.Count; i++)
                {
                    var next = i + 1 < parts.Count ? new List<string> { ids[i + 1] } : after;
                    if (parts[i].type == "FlowCondition")
                        created[i]["OutputPins"] = new JsonArray(new JsonObject { ["NextNodeIds"] = Arr(next) }, new JsonObject { ["NextNodeIds"] = Arr(hookEntry && falsePin != null ? new List<string> { falsePin } : new List<string>()) });
                    else created[i]["OutputPins"] = new JsonArray(new JsonObject { ["NextNodeIds"] = Arr(next) });
                }
                return ids[0];
            }

            static JsonArray Arr(List<string> ids) => new(ids.Select(i => (JsonNode)i).ToArray());

            /// <summary>Where a mod node leads: its next nodes, the mod nodes hooked onto it, or <paramref name="end"/>.</summary>
            List<string> Successors(ConversationNode n, string end)
            {
                var res = new List<string>();
                foreach (var sel in n.NextNodes)
                {
                    if (sel is ConversationNodeModdedNameSelector m) { res.Add(Unit(_ic.Modded(m), end, null, false, false)); continue; }
                    var t = _ic.GameNode(sel, out _);
                    res.Add(Target(t));
                }
                // Mod nodes hooked onto this one (a modded-name selector as the hook): SMK's link rules on the new node.
                var hooked = _ic.HooksOn(n).ToList();
                foreach (var (h, hook) in hooked.Where(x => x.hook.Mode == HookMode.Override)) { res.Clear(); res.Add(Unit(h, end, null, false, false)); }
                foreach (var (h, hook) in hooked.Where(x => x.hook.Mode == HookMode.ConditionGated)) res.Add(Unit(h, end, null, false, false));
                foreach (var (h, hook) in hooked.Where(x => x.hook.Mode == HookMode.Split))
                {
                    var inner = Unit(h, null, null, false, false);
                    _ic._c.Notes.Add($"{h.Name}: split hook onto the mod's own node {n.Name}: it goes on where {n.Name} went only through the next nodes it names");
                    res.Clear(); res.Add(inner);
                }
                if (res.Count == 0 && end != null) res.Add(end);
                return res.Distinct(StringComparer.Ordinal).ToList();
            }

            /// <summary>A game node a new node leads to: linked directly when beside the anchor, else through a new jump.</summary>
            string Target(string t)
            {
                var store = _ic._g.Store;
                if ((ConversationEdits.Str(store.Get(t), "Parent") ?? "") == Parent)
                {
                    if (!Links.Contains(t)) Links.Add(t);
                    return t;
                }
                var root = _ic._g.RootOf(_conv);
                if (root == null || !store.IsInside(t, root)) throw new Refuse($"it leads to {t}, which is not part of the conversation it edits");
                return Add("FlowJump", "jump|" + t, new JsonObject { ["Target"] = t }, new JsonArray(new JsonObject { ["NextNodeIds"] = new JsonArray() }));
            }
        }
    }
}

/// <summary>JSON output options shared by the SMK compiler.</summary>
static class StoryModJson
{
    public static readonly JsonSerializerOptions Indented = new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping, WriteIndented = true };
}
