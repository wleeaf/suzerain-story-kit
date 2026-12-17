using System.Text;
using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>
/// What a player who plays in another language than English reads of a mod.
///
/// The game shows a text through StringExtensions.Localize(text, id, path): it looks up "{id}.{path}" (a record's or
/// a dialogue node's Id, then a name the code gives the field, such as "DecisionProperties.DecisionName" or "Text") in
/// the translation of the language chosen in Options (LocalizationHelper.GetLocalizedText), and shows the record's own
/// English text when there is none. So without the kit, a mod's new texts show in English (their ids are the mod's own,
/// in no translation), while a game text a mod rewrote would show the game's old translation, as if the mod had not
/// changed it. The kit hooks Localize (<see cref="LocalisationHooks"/>) and decides with <see cref="Pick"/>:
/// <list type="number">
/// <item>A translation a mod ships (lang/&lt;Language&gt;.json) of the text the record has now: that.</item>
/// <item>Else, a translation of a text a mod changed: the record's own text (the mod's English) instead, never the game's
/// stale one. A text counts as changed when it is not among the record's texts as the game had them before any mod
/// (<see cref="NoteChanges"/>, worked out once, at the end of the merge).</item>
/// <item>Else what the game shows.</item>
/// </list>
/// lang/&lt;Language&gt;.json (Chinese, Japanese, Czech or BrazilianPortuguese, the game's names for its languages):
/// <code>{"texts": [{"id": "0x…", "expect": "fingerprint of the English", "text": "the translation"},
///                  {"file": "DecisionData", "name": "NameInDatabase", "source": "the English", "text": "…"}]}</code>
/// Each entry names the record or dialogue node (its "id", or a record's "file" and "name") and the English text it
/// translates ("source", or its fingerprint "expect", <see cref="Fingerprint.Text"/>); "field" may say which field, for
/// people reading the file, and changes nothing. A translation is matched on the English it was written for, so when
/// the English changes (a mod update, the game, another mod) it is no longer shown and the English is, rather than a
/// translation of something else. A mod can translate its own texts and the game's (a translation mod). Later mods win.
/// </summary>
public static class Localisation
{
    /// <summary>The game's languages (LocalizationHelper.Language), by number; the file names of lang/.</summary>
    public static readonly string[] Languages = { "English", "Chinese", "Japanese", "Czech", "BrazilianPortuguese" };
    public const string Folder = "lang";

    /// <summary>For each language: id → fingerprint of the English text → the translation.</summary>
    static readonly Dictionary<string, Dictionary<string, string>>[] Texts = new Dictionary<string, Dictionary<string, string>>[5];
    /// <summary>Records and nodes a mod changed a text of: id → every text the game's own record had.</summary>
    static readonly Dictionary<string, HashSet<string>> Changed = new(StringComparer.Ordinal);
    /// <summary>Entries that name a record by file and name, until the end of the merge finds its id.</summary>
    static readonly List<(int lang, string file, string name, string expect, string text, MergeRecord rec)> ByName = new();

    /// <summary>Whether the merge notes the game texts mods changed (<see cref="NoteChanges"/>, about a second when a mod edits
    /// the game's lines, for the 137 MB dialogue file). The plugin turns it off when the game starts in English, which
    /// shows no translation to go stale; a player who switches language later gets the mods' translations, and the
    /// game's for texts the mods changed until the next start.</summary>
    public static bool NoteGameChanges = true;

    /// <summary>Whether there is anything to do: when not, the hooks are not even put in.</summary>
    public static bool Active => Changed.Count > 0 || Texts.Any(t => t != null && t.Count > 0);
    public static int TranslationCount(int lang) => Texts[lang]?.Values.Sum(v => v.Count) ?? 0;
    public static int ChangedCount => Changed.Count;

    public static void Clear()
    {
        Array.Clear(Texts);
        Changed.Clear();
        ByName.Clear();
    }

    /// <summary>The language a lang/ file is for, by its name ("Chinese.json"), or -1. English needs none.</summary>
    public static int LanguageOf(string fileName)
    {
        var n = Path.GetFileNameWithoutExtension(fileName ?? "");
        for (int i = 1; i < Languages.Length; i++) if (string.Equals(n, Languages[i], StringComparison.OrdinalIgnoreCase)) return i;
        return -1;
    }

    /// <summary>Reads a mod's lang/&lt;Language&gt;.json into the translations, over earlier mods' of the same texts. A bad
    /// file or entry is a problem in <paramref name="rec"/>; it never keeps the mod out.</summary>
    public static void Read(string language, string json, MergeRecord rec)
    {
        int lang = LanguageOf(language);
        if (lang < 0) { rec.Problems.Add($"lang/{language}.json: the game has no language '{language}' (it has {string.Join(", ", Languages.Skip(1))}); not read"); return; }
        JsonDocument doc;
        try { doc = JsonDocument.Parse(json, StoryMod.JsonOptions); }
        catch (Exception e) { rec.Problems.Add($"lang/{language}.json is not valid JSON ({e.Message}); not read"); return; }
        using (doc)
        {
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("texts", out var list) || list.ValueKind != JsonValueKind.Array)
            { rec.Problems.Add($"lang/{language}.json must be {{\"texts\": [...]}}; not read"); return; }
            int n = 0, i = 0;
            foreach (var e in list.EnumerateArray())
            {
                i++;
                string S(string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
                var (id, file, name, expect, source, text) = (S("id"), S("file"), S("name"), S("expect"), S("source"), S("text"));
                var where = $"lang/{language}.json text {i}";
                if (text == null) { rec.Problems.Add($"{where} has no \"text\"; skipped"); continue; }
                expect ??= source != null ? Fingerprint.Text(source) : null;
                if (expect == null) { rec.Problems.Add($"{where} doesn't say which English it translates (\"source\" or \"expect\"); skipped"); continue; }
                if (!string.IsNullOrEmpty(id)) Add(lang, id, expect, text);
                else if (!string.IsNullOrEmpty(file) && !string.IsNullOrEmpty(name)) ByName.Add((lang, file, name, expect, text, rec));
                else { rec.Problems.Add($"{where} names no record (\"id\", or \"file\" and \"name\"); skipped"); continue; }
                n++;
            }
            rec.Notes.Add($"lang/{language}.json: {n} translated text(s)");
        }
    }

    static void Add(int lang, string id, string expect, string text)
    {
        var byId = Texts[lang] ??= new(StringComparer.Ordinal);
        if (!byId.TryGetValue(id, out var byFp)) byId[id] = byFp = new(StringComparer.Ordinal);
        byFp[expect] = text;
    }

    /// <summary>At the end of the merge: the ids of the records lang/ entries name by file and name
    /// (<paramref name="idOf"/>: the record's Id in the merged database, or null).</summary>
    public static void Resolve(Func<string, string, string> idOf)
    {
        foreach (var (lang, file, name, expect, text, rec) in ByName)
        {
            string id = null;
            try { id = idOf(file, name); } catch { }
            if (id == null) rec.Problems.Add($"lang/{Languages[lang]}.json: {file} has no record {name}; its translation is not used");
            else Add(lang, id, expect, text);
        }
        ByName.Clear();
    }

    /// <summary>Files whose records hold no text a player reads: the flow's logic nodes and the underscore files.</summary>
    public static bool HasPlayerText(string file) =>
        !file.StartsWith("_", StringComparison.Ordinal) && (!file.StartsWith("Flow", StringComparison.Ordinal) || file == "FlowDialogueFragmentData");

    /// <summary>Notes the records and nodes of a file whose texts the mods changed (<paramref name="current"/> against
    /// the game's own <paramref name="vanilla"/>): those with a text the game's record does not have. Items the game does
    /// not have are left alone (no translation has their ids). Items are found by "Id"; only those whose bytes differ
    /// are read.</summary>
    public static void NoteChanges(string file, byte[] vanilla, byte[] current)
    {
        if (!NoteGameChanges || !HasPlayerText(file) || ReferenceEquals(vanilla, current)) return;
        var keys = new[] { "Id" };
        var (_, _, before) = JsonMerge.ScanItems(vanilla, keys);
        var at = new Dictionary<string, (int s, int e)>(before.Count, StringComparer.Ordinal);
        foreach (var (s, e, k) in before) foreach (var key in k) if (key.StartsWith("Id\0", StringComparison.Ordinal)) at.TryAdd(key[3..], (s, e));
        var (_, _, after) = JsonMerge.ScanItems(current, keys);
        foreach (var (s, e, k) in after)
            foreach (var key in k)
            {
                if (!key.StartsWith("Id\0", StringComparison.Ordinal) || !at.TryGetValue(key[3..], out var old)) continue;
                if (vanilla.AsSpan(old.s, old.e - old.s).SequenceEqual(current.AsSpan(s, e - s))) continue;
                var game = Strings(vanilla, old.s, old.e);
                if (Strings(current, s, e).IsSubsetOf(game)) continue;
                var id = key[3..];
                if (Changed.TryGetValue(id, out var had)) had.UnionWith(game); else Changed[id] = game;
            }
    }

    /// <summary>Every string value (not property names) of one JSON item.</summary>
    static HashSet<string> Strings(byte[] bytes, int start, int end)
    {
        var set = new HashSet<string>(StringComparer.Ordinal);
        var r = new Utf8JsonReader(bytes.AsSpan(start, end - start), new JsonReaderOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true });
        while (r.Read()) if (r.TokenType == JsonTokenType.String) set.Add(r.GetString());
        return set;
    }

    /// <summary>What to show for a text the game localizes: <paramref name="text"/> is the record's (or node's) own text,
    /// <paramref name="id"/> its id, <paramref name="shown"/> what the game chose (its translation, or the text).
    /// <paramref name="stale"/>: false leaves the game's translations of changed texts (research: as without the kit).</summary>
    public static string Pick(int lang, string id, string text, string shown, bool stale = true)
    {
        if (lang <= 0 || lang >= Languages.Length || id == null || text == null) return shown;
        if (Texts[lang] is { } byId && byId.TryGetValue(id, out var byFp) && byFp.TryGetValue(Fingerprint.Text(text), out var mine)) return mine;
        if (stale && shown != text && Changed.TryGetValue(id, out var game) && !game.Contains(text)) return text;
        return shown;
    }

    /// <summary>The id part of a localization key ("0x0100….DecreeProperties.Title" → "0x0100…").</summary>
    public static string IdOfKey(string key)
    {
        if (key == null) return null;
        int dot = key.IndexOf('.');
        return dot > 0 ? key[..dot] : null;
    }
}
