using System.Globalization;
using System.Text;
using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>
/// Builds StoryMods/dialogue-index-&lt;pack&gt;.json: the player's own conversations of one story pack (their outline and
/// text) and the texts of its news, reports, decisions, decrees, situations, policies, journal and codex entries, so
/// the editor can show them and fingerprint what a writer edits. Written from the game as the player has it (before
/// any mod is merged), on the player's computer, like game-index.json; never shipped.
/// tools/dialogue-index.py writes exactly the same bytes from extracted game files; keep the two in step.
///
/// A file: {"stamp", "format", "pack", "players": [character ids], "conversations": [...], "dialogues": [...],
/// "entities": [...]}.
/// A conversation: {"name", "kind" (conversation | narration | epilogue | prologue), "title", "subtitle", "token", "dialogue", "root"
/// (the flow dialogue's id, "" when not found)}. The story's epilogue (StoryPackDetails, EpilogueConversation) is listed as
/// a conversation of kind "epilogue" named "$epilogue:&lt;pack&gt;" (<see cref="EpilogueName"/>), and its prologue
/// (PrologueConversation, dialogue format 10) as one of kind "prologue" named "$prologue:&lt;pack&gt;", so they can be shown and edited. A dialogue: {"root", "nodes"}: every node inside it, sub-containers
/// included, once per dialogue however many conversations use it. A node (keys in this order, absent when empty):
///   id; k (line | if | do | hub | jump | link | box); p (parent, when not the conversation's own dialogue);
///   s (speaker id), r (1: a player response), t (text), m (menu text), sd (stage directions) for lines;
///   x (expression) for if and do; n (display name) for hub, link and box; j (target) for jump;
///   o (output pins, lists of node ids); st (1: start node); ex (1: exit node); pos ([x, y], whole numbers, for
///   responses: the game orders a menu by it); f (the node's fingerprint, see Fingerprint.Node; from dialogue format 11 a line's
///   stage directions are part of it).
/// An entity: {"file", "name", "fields": {"Group.Field": value}} with the fields a text or decree edit can change.
/// </summary>
public static class DialogueIndex
{
    public const int Format = 1;
    public const string FilePrefix = "dialogue-index-";

    /// <summary>Text fields per entity file, in the order they are written.</summary>
    public static readonly (string file, string group, string[] fields)[] EntityFields =
    {
        // Texts of the game's panels, map and top bar (dialogue format 9): a text edit rewrites them for good.
        ("AssignmentEntryData", "AssignmentEntryProperties", new[] { "Title", "Description" }),
        ("AssignmentPanelData", "AssignmentPanelProperties", new[] { "Title", "Description", "StatText" }),
        ("CarouselChoiceOptionData", "CarouselChoiceOptionProperties", new[] { "Title", "Description" }),
        ("CarouselChoicePageData", "CarouselChoicePageProperties", new[] { "Title" }),
        ("ConversationData", "ConversationProperties", new[] { "Title", "Subtitle" }),
        ("GraphPanelData", "GraphPanelProperties", new[] { "Title", "Subtitle", "YAxisTitle" }),
        ("HUDPeriodicStatModifierData", "HUDPeriodicStatModifierProperties", new[] { "Description" }),
        ("HUDPortraitStatData", "HUDPortraitStatProperties", new[] { "Title" }),
        ("HUDStatData", "HUDStatProperties", new[] { "Title" }),
        ("HUDTextStatData", "HUDTextStatProperties", new[] { "Title", "VeryBadText", "BadText", "NeutralText", "GoodText", "VeryGoodText" }),
        ("MapTokenData", "MapTokenProperties", new[] { "Title", "Subtitle" }),
        ("MultipleChoiceOptionData", "MultipleChoiceOptionProperties", new[] { "Title" }),
        ("MultipleChoicePageData", "MultipleChoicePageProperties", new[] { "Title", "Subtitle" }),
        ("NarrationData", "NarrationProperties", new[] { "Title", "Subtitle" }),
        ("PagedDecisionPanelData", "PagedDecisionPanelProperties", new[] { "Title", "Description", "PanelBarText", "PanelCounterText" }),
        ("TimelineElementData", "TimelineElementProperties", new[] { "Year", "Description" }),
        ("TooltipData", "TooltipProperties", new[] { "Title", "Description" }),
        ("CodexEntryData", "CodexEntryProperties", new[] { "Title", "Description" }),
        ("DecisionData", "DecisionProperties", new[] { "Title", "Description", "HubTitle", "HubDescription", "Options" }),
        ("DecreeApprovalData", "DecreeApprovalProperties", new[] { "DecreeApprovalCharacter", "DecreeApprovalConditions" }),
        ("DecreeData", "DecreeProperties", new[] { "Title", "Description", "CostText", "IsEnabled", "OnDecreeEnact", "DecreeCategoryString",
            "AssignedDecreePanel", "HiddenUntilTurnNo", "HiddenUntilStepNo", "ErrorValidationDatas", "DecreeApprovals" }),
        ("JournalEntryData", "JournalEntryProperties", new[] { "Description" }),
        ("NewsData", "NewsProperties", new[] { "Title", "Description", "Newspaper" }),
        ("PolicyData", "PolicyProperties", new[] { "Title", "Description" }),
        ("ReportData", "ReportProperties", new[] { "Title", "Description" }),
        ("SituationData", "SituationProperties", new[] { "Title", "Description" }),
    };

    static readonly Dictionary<string, string> Kinds = new(StringComparer.Ordinal)
    {
        ["FlowDialogueFragment"] = "line", ["FlowCondition"] = "if", ["FlowInstruction"] = "do", ["FlowHub"] = "hub",
        ["FlowJump"] = "jump", ["FlowConnector"] = "link", ["FlowFragment"] = "box", ["FlowDialogue"] = "box",
    };

    sealed class Conv
    {
        public string Name, Kind, Title, Subtitle, Token, Dialogue, Root = "";
        public List<string> Packs = new();
        public List<(string id, string json)> Nodes = new();
    }

    static readonly System.Text.RegularExpressions.Regex MusicCall =
        new(@"PlayMusic\(\\""([^\\""]+)\\""(?:\s*,\s*\\""([^\\""]+)\\"")?", System.Text.RegularExpressions.RegexOptions.Compiled);
    static readonly System.Text.RegularExpressions.Regex SoundCall =
        new(@"PlaySoundEffect\(\\""([^\\""]+)\\""", System.Text.RegularExpressions.RegexOptions.Compiled);

    /// <summary>The music tracks (intros and loops) and sound effects the game's own scenes play, read from dialogue
    /// index texts (their instruction nodes and stage directions, where a quote is written \"): the names the editor
    /// offers for a mod's music and sound cues (game index format 7).</summary>
    public static (SortedSet<string> music, SortedSet<string> sounds) Audio(IEnumerable<string> indexTexts)
    {
        var music = new SortedSet<string>(StringComparer.Ordinal);
        var sounds = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var t in indexTexts)
        {
            if (t == null) continue;
            foreach (System.Text.RegularExpressions.Match m in MusicCall.Matches(t))
            {
                music.Add(m.Groups[1].Value);
                if (m.Groups[2].Success) music.Add(m.Groups[2].Value);
            }
            foreach (System.Text.RegularExpressions.Match m in SoundCall.Matches(t)) sounds.Add(m.Groups[1].Value);
        }
        return (music, sounds);
    }

    /// <summary>The game index's field set (true) when a dialogue index could not be written or read: "dialogueIndexes"
    /// then lists only the files that are there, and the next start builds them all again (<see cref="Fresh"/>).</summary>
    public const string IncompleteField = "dialogueIndexesIncomplete";

    /// <summary>Writes each story pack's index (pack → text) into <paramref name="dir"/>. One file that cannot be written
    /// does not stop the others; <c>complete</c> is false then, and the names are only the files written.</summary>
    public static (List<string> names, List<string> texts, bool complete) Write(IEnumerable<KeyValuePair<string, string>> files, string dir, Action<string> warn)
    {
        var names = new List<string>(); var texts = new List<string>(); bool complete = true;
        foreach (var (pack, text) in files)
        {
            var name = FilePrefix + pack + ".json";
            try { Files.WriteAtomic(Path.Combine(dir, name), text); }
            catch (Exception e) { complete = false; warn?.Invoke($"Dialogue index {name} could not be written: {e.Message}"); continue; }
            names.Add(name); texts.Add(text);
        }
        return (names, texts, complete);
    }

    /// <summary>The dialogue indexes a game index lists are current: the list is complete (not marked
    /// <see cref="IncompleteField"/>, not empty), and every file is in <paramref name="dir"/> with this stamp (read from
    /// its start only: the files are tens of megabytes).</summary>
    public static bool Fresh(JsonElement index, string stamp, string dir)
    {
        if (index.ValueKind != JsonValueKind.Object) return false;
        if (index.TryGetProperty(IncompleteField, out var inc) && inc.ValueKind != JsonValueKind.False) return false;
        if (!index.TryGetProperty("dialogueIndexes", out var list) || list.ValueKind != JsonValueKind.Array || list.GetArrayLength() == 0) return false;
        var sb = new StringBuilder("{\"stamp\":"); JsonText.String(sb, stamp);
        var want = sb.ToString();
        foreach (var f in list.EnumerateArray())
        {
            if (f.ValueKind != JsonValueKind.String || string.IsNullOrEmpty(f.GetString())) return false;
            var path = Path.Combine(dir, f.GetString());
            if (!File.Exists(path)) return false;
            var head = new char[Math.Min(4096, want.Length + 64)];
            using var r = new StreamReader(path);
            var n = r.ReadBlock(head, 0, head.Length);
            if (!new string(head, 0, n).StartsWith(want, StringComparison.Ordinal)) return false;
        }
        return true;
    }

    /// <summary>One file text per story pack that has conversations (pack name → JSON).</summary>
    public static Dictionary<string, string> Build(IDatabaseTexts db, string stamp)
    {
        // Players: a response is a line spoken by one (the game's FlowRunner asks EntityStore.IsPlayerCharacter).
        var players = new List<(string id, List<string> packs)>();
        Each(db, "CharacterData", c =>
        {
            if (!(c.TryGetProperty("CharacterProperties", out var cp) && FlowItems.True(cp, "IsPlayer"))) return;
            players.Add((FlowItems.Str(c, "Id") ?? "", Packs(c)));
        });
        var playerIds = new HashSet<string>(players.Select(p => p.id), StringComparer.Ordinal);

        // Containers (dialogues and fragments): parent and name, for dialogue paths and for which conversation a node is in.
        var containers = new Dictionary<string, (string parent, string name)>(StringComparer.Ordinal);
        foreach (var file in new[] { "FlowFragmentData", "FlowDialogueData" })
            Each(db, file, n => { var id = FlowItems.Str(n, "Id"); if (id != null) containers[id] = (FlowItems.Str(n, "Parent") ?? "", FlowItems.Str(n, "DisplayName") ?? ""); });
        // Dialogue keys as the game builds them: the display names below the root, joined by "/".
        var byPath = new Dictionary<string, string>(StringComparer.Ordinal);
        var byName = new Dictionary<string, string>(StringComparer.Ordinal);
        Each(db, "FlowDialogueData", n =>
        {
            var id = FlowItems.Str(n, "Id"); if (id == null) return;
            var parts = new List<string>();
            var cur = id;
            for (int guard = 0; guard < 64 && containers.TryGetValue(cur, out var c) && containers.ContainsKey(c.parent); guard++) { parts.Add(c.name); cur = c.parent; }
            parts.Reverse();
            byPath.TryAdd(string.Join("/", parts), id);
            byName.TryAdd(containers[id].name, id);
        });

        var convs = new List<Conv>();
        foreach (var (file, group, kind) in new[] { ("ConversationData", "ConversationProperties", "conversation"), ("NarrationData", "NarrationProperties", "narration") })
            Each(db, file, e =>
            {
                if (FlowItems.True(e, "IsWIP")) return;
                var c = new Conv { Name = FlowItems.Str(e, "NameInDatabase") ?? "", Kind = kind, Packs = Packs(e) };
                if (e.TryGetProperty(group, out var p))
                {
                    c.Title = FlowItems.Str(p, "Title") ?? ""; c.Subtitle = FlowItems.Str(p, "Subtitle") ?? ""; c.Dialogue = FlowItems.Str(p, "Dialogue") ?? "";
                }
                c.Title ??= ""; c.Subtitle ??= ""; c.Dialogue ??= "";
                c.Token = e.TryGetProperty("AssignedTokenProperties", out var t) ? FlowItems.Str(t, "AssignedToken") ?? "" : "";
                c.Root = byPath.TryGetValue(c.Dialogue, out var r) ? r : byName.TryGetValue(c.Dialogue, out var r2) ? r2 : "";
                convs.Add(c);
            });
        foreach (var (pack, path) in Epilogues(db))
            convs.Add(new Conv { Name = EpilogueName(pack), Kind = "epilogue", Title = "Epilogue", Subtitle = "", Token = "", Dialogue = path, Packs = new() { pack },
                Root = byPath.TryGetValue(path, out var er) ? er : byName.TryGetValue(path, out var er2) ? er2 : "" });
        // Dialogue format 10: each story's prologue too, as a conversation of kind "prologue".
        foreach (var (pack, path) in Prologues(db))
            convs.Add(new Conv { Name = PrologueName(pack), Kind = "prologue", Title = "Prologue", Subtitle = "", Token = "", Dialogue = path, Packs = new() { pack },
                Root = byPath.TryGetValue(path, out var pr) ? pr : byName.TryGetValue(path, out var pr2) ? pr2 : "" });
        // Which conversations each container belongs to (a dialogue nested in another belongs to both).
        var rootsOf = new Dictionary<string, List<Conv>>(StringComparer.Ordinal);
        foreach (var c in convs) if (c.Root.Length > 0) (rootsOf.TryGetValue(c.Root, out var l) ? l : rootsOf[c.Root] = new()).Add(c);
        var memo = new Dictionary<string, List<Conv>>(StringComparer.Ordinal);
        List<Conv> In(string container)
        {
            if (memo.TryGetValue(container, out var hit)) return hit;
            var res = new List<Conv>();
            var cur = container;
            for (int guard = 0; guard < 64 && cur.Length > 0; guard++)
            {
                if (rootsOf.TryGetValue(cur, out var l)) res.AddRange(l);
                if (!containers.TryGetValue(cur, out var c)) break;
                cur = c.parent;
            }
            return memo[container] = res;
        }

        foreach (var file in FlowItems.NodeFiles)
        {
            var type = FlowItems.TypeOf(file);
            if (!Kinds.TryGetValue(type, out var kind)) continue;
            Each(db, file, n =>
            {
                var id = FlowItems.Str(n, "Id"); var parent = FlowItems.Str(n, "Parent") ?? "";
                if (id == null) return;
                var owners = In(parent);
                if (owners.Count == 0) return;
                foreach (var c in owners) c.Nodes.Add((id, Outline(n, type, kind, parent == c.Root ? null : parent, playerIds)));
            });
        }

        // Text entities per pack.
        var entities = new List<(string file, string name, List<string> packs, string json)>();
        foreach (var (file, group, fields) in EntityFields)
            Each(db, file, e =>
            {
                if (FlowItems.True(e, "IsWIP") || !e.TryGetProperty(group, out var g) || g.ValueKind != JsonValueKind.Object) return;
                var name = FlowItems.Str(e, "NameInDatabase"); if (string.IsNullOrEmpty(name)) return;
                var sb = new StringBuilder();
                sb.Append("{\"file\":"); JsonText.String(sb, file); sb.Append(",\"name\":"); JsonText.String(sb, name); sb.Append(",\"fields\":{");
                bool first = true;
                foreach (var f in fields)
                {
                    if (!g.TryGetProperty(f, out var v)) continue;
                    if (!first) sb.Append(','); first = false;
                    JsonText.String(sb, group + "." + f); sb.Append(':'); JsonText.Element(sb, v);
                }
                sb.Append("}}");
                entities.Add((file, name, Packs(e), sb.ToString()));
            });

        var packNames = new List<string>();
        Each(db, "_StoryPacks", p => { var n = FlowItems.Str(p, "NameInDatabase"); if (!string.IsNullOrEmpty(n)) packNames.Add(n); });
        var outFiles = new Dictionary<string, string>(StringComparer.Ordinal);
        bool Of(List<string> packs, string pack) => packs.Count == 0 || packs.Contains(pack);
        foreach (var pack in packNames.Distinct().OrderBy(p => p, StringComparer.Ordinal))
        {
            var mine = convs.Where(c => Of(c.Packs, pack)).OrderBy(c => c.Name, StringComparer.Ordinal).ThenBy(c => c.Kind, StringComparer.Ordinal).ToList();
            if (mine.Count == 0) continue;
            var sb = new StringBuilder(1 << 20);
            sb.Append("{\"stamp\":"); JsonText.String(sb, stamp); sb.Append(",\"format\":").Append(Format).Append(",\"pack\":"); JsonText.String(sb, pack);
            sb.Append(",\"players\":[");
            bool first = true;
            foreach (var p in players.Where(p => Of(p.packs, pack)).Select(p => p.id).OrderBy(x => x, StringComparer.Ordinal))
            { if (!first) sb.Append(','); first = false; JsonText.String(sb, p); }
            sb.Append("],\"conversations\":[");
            for (int i = 0; i < mine.Count; i++)
            {
                var c = mine[i];
                if (i > 0) sb.Append(',');
                sb.Append("{\"name\":"); JsonText.String(sb, c.Name);
                sb.Append(",\"kind\":"); JsonText.String(sb, c.Kind);
                sb.Append(",\"title\":"); JsonText.String(sb, c.Title);
                sb.Append(",\"subtitle\":"); JsonText.String(sb, c.Subtitle);
                sb.Append(",\"token\":"); JsonText.String(sb, c.Token);
                sb.Append(",\"dialogue\":"); JsonText.String(sb, c.Dialogue);
                sb.Append(",\"root\":"); JsonText.String(sb, c.Root);
                sb.Append('}');
            }
            sb.Append("],\"dialogues\":[");
            bool fd = true;
            foreach (var c in mine.Where(c => c.Root.Length > 0).GroupBy(c => c.Root).Select(g => g.First()).OrderBy(c => c.Root, StringComparer.Ordinal))
            {
                if (!fd) sb.Append(','); fd = false;
                sb.Append("{\"root\":"); JsonText.String(sb, c.Root); sb.Append(",\"nodes\":[");
                bool fn = true;
                foreach (var (_, json) in c.Nodes.OrderBy(x => x.id, StringComparer.Ordinal)) { if (!fn) sb.Append(','); fn = false; sb.Append(json); }
                sb.Append("]}");
            }
            sb.Append("],\"entities\":[");
            first = true;
            foreach (var e in entities.Where(e => Of(e.packs, pack)).OrderBy(e => e.file, StringComparer.Ordinal).ThenBy(e => e.name, StringComparer.Ordinal))
            { if (!first) sb.Append(','); first = false; sb.Append(e.json); }
            sb.Append("]}");
            outFiles[pack] = sb.ToString();
        }
        return outFiles;
    }

    static string Outline(JsonElement n, string type, string kind, string parent, HashSet<string> players)
    {
        var sb = new StringBuilder(256);
        sb.Append("{\"id\":"); JsonText.String(sb, FlowItems.Str(n, "Id"));
        sb.Append(",\"k\":"); JsonText.String(sb, kind);
        void Opt(string key, string v) { if (!string.IsNullOrEmpty(v)) { sb.Append(",\"").Append(key).Append("\":"); JsonText.String(sb, v); } }
        Opt("p", parent);
        var speaker = FlowItems.Str(n, "Speaker") ?? "";
        if (kind == "line")
        {
            Opt("s", speaker);
            if (players.Contains(speaker)) sb.Append(",\"r\":1");
            Opt("t", FlowItems.Str(n, "Text")); Opt("m", FlowItems.Str(n, "MenuText")); Opt("sd", FlowItems.Str(n, "StageDirections"));
        }
        else if (kind == "if" || kind == "do") Opt("x", FlowItems.Str(n, "Expression"));
        else if (kind == "jump") Opt("j", FlowItems.Str(n, "Target"));
        else Opt("n", FlowItems.Str(n, "DisplayName"));
        sb.Append(",\"o\":[");
        if (n.TryGetProperty("OutputPins", out var pins) && pins.ValueKind == JsonValueKind.Array)
        {
            bool fp = true;
            foreach (var pin in pins.EnumerateArray())
            {
                if (!fp) sb.Append(','); fp = false;
                sb.Append('[');
                bool fi = true;
                if (pin.ValueKind == JsonValueKind.Object && pin.TryGetProperty("NextNodeIds", out var ids) && ids.ValueKind == JsonValueKind.Array)
                    foreach (var x in ids.EnumerateArray())
                        if (x.ValueKind == JsonValueKind.String) { if (!fi) sb.Append(','); fi = false; JsonText.String(sb, x.GetString()); }
                sb.Append(']');
            }
        }
        sb.Append(']');
        if (FlowItems.True(n, "IsStartNode")) sb.Append(",\"st\":1");
        if (FlowItems.True(n, "IsExitNode")) sb.Append(",\"ex\":1");
        // where it stands on the game's canvas: the order of a menu's answers, and which of a box's starts is tried first
        if (((kind == "line" && players.Contains(speaker)) || FlowItems.True(n, "IsStartNode")) && n.TryGetProperty("Position", out var pos) && pos.ValueKind == JsonValueKind.Object)
        {
            double Get(string k) => pos.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 0;
            sb.Append(",\"pos\":[").Append(((long)Math.Floor(Get("x"))).ToString(CultureInfo.InvariantCulture)).Append(',')
              .Append(((long)Math.Floor(Get("y"))).ToString(CultureInfo.InvariantCulture)).Append(']');
        }
        sb.Append(",\"f\":"); JsonText.String(sb, Fingerprint.Node(type, speaker, FlowItems.Str(n, "Text"), FlowItems.Str(n, "MenuText"), FlowItems.Str(n, "Expression"),
            kind == "line" ? FlowItems.Str(n, "StageDirections") : null));
        sb.Append('}');
        return sb.ToString();
    }

    /// <summary>The name a story's epilogue goes by in the dialogue index and in conversation edits.</summary>
    public static string EpilogueName(string pack) => "$epilogue:" + pack;

    /// <summary>The name a story's prologue goes by in the dialogue index and in conversation edits (dialogue format 10).</summary>
    public static string PrologueName(string pack) => "$prologue:" + pack;

    /// <summary>Each story pack's epilogue dialogue path (StoryPackDetails, StoryPackConfigurationProperties.EpilogueConversation).</summary>
    public static List<(string pack, string path)> Epilogues(IDatabaseTexts db) => Details(db, "EpilogueConversation");

    /// <summary>Each story pack's prologue dialogue path (StoryPackConfigurationProperties.PrologueConversation).</summary>
    public static List<(string pack, string path)> Prologues(IDatabaseTexts db) => Details(db, "PrologueConversation");

    static List<(string pack, string path)> Details(IDatabaseTexts db, string field)
    {
        var details = new Dictionary<string, string>(StringComparer.Ordinal);
        Each(db, "StoryPackDetails", d =>
        {
            var n = FlowItems.Str(d, "NameInDatabase");
            if (n != null && d.TryGetProperty("StoryPackConfigurationProperties", out var c) && c.ValueKind == JsonValueKind.Object
                && FlowItems.Str(c, field) is string path && path.Length > 0) details[n] = path;
        });
        var res = new List<(string, string)>();
        Each(db, "_StoryPacks", p =>
        {
            var n = FlowItems.Str(p, "NameInDatabase"); var d = FlowItems.Str(p, "Details");
            if (!string.IsNullOrEmpty(n) && d != null && details.TryGetValue(d, out var path)) res.Add((n, path));
        });
        return res;
    }

    static List<string> Packs(JsonElement e)
    {
        var l = new List<string>();
        if (e.TryGetProperty("StoryPacks", out var sp) && sp.ValueKind == JsonValueKind.Array)
            foreach (var x in sp.EnumerateArray()) if (x.ValueKind == JsonValueKind.String) l.Add(x.GetString());
        return l;
    }

    static void Each(IDatabaseTexts db, string file, Action<JsonElement> f)
    {
        if (db.Has(file)) FlowItems.Each(MergeDb.Utf8Of(db, file), f);
    }
}
