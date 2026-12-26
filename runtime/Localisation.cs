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
/// A language the game doesn't have (Italian, Arabic, ...: a kit language) is shown whatever Options says, through the
/// same hook: the game is left in English and the kit puts in the translation (<see cref="Choose"/> picks which kit
/// language when several are installed). Its interface texts (menus, buttons, labels the game's code or scenes set)
/// are matched on their English by <see cref="Interface"/>, through hooks on TextMeshPro (<see cref="InterfaceHooks"/>).
/// lang/&lt;Language&gt;.json (Chinese, Japanese, Czech or BrazilianPortuguese, the game's names for its languages, or a
/// kit language's name):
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
    /// <summary>The first number of a language the game doesn't have (a kit language: Italian, Arabic, ...).</summary>
    public const int FirstKitLanguage = 5;

    /// <summary>Every language by number: the game's, then the kit languages mods' lang/ files named, in the order found.
    /// Numbers stay the same for the whole session.</summary>
    static readonly List<string> Names = new(Languages);
    public static string Name(int lang) => lang >= 0 && lang < Names.Count ? Names[lang] : lang.ToString();
    public static int LanguageCount => Names.Count;

    /// <summary>For each language: id → fingerprint of the English text → the translation.</summary>
    static readonly List<Dictionary<string, Dictionary<string, string>>> Texts = new();
    /// <summary>For each language: its interface texts and how it is written.</summary>
    static readonly List<LanguageInfo> Info = new();
    /// <summary>Records and nodes a mod changed a text of: id → every text the game's own record had.</summary>
    static readonly Dictionary<string, HashSet<string>> Changed = new(StringComparer.Ordinal);
    /// <summary>Entries that name a record by file and name, until the end of the merge finds its id.</summary>
    static readonly List<(int lang, string file, string name, string expect, string text, MergeRecord rec)> ByName = new();

    /// <summary>The kit language shown (a number from <see cref="FirstKitLanguage"/>), or -1: the game's language
    /// (Options) decides, as without kit languages. Set by <see cref="Choose"/>.</summary>
    public static int KitLanguage { get; private set; } = -1;

    /// <summary>Whether the merge notes the game texts mods changed (<see cref="NoteChanges"/>, about a second when a mod edits
    /// the game's lines, for the 137 MB dialogue file). The plugin turns it off when the game starts in English, which
    /// shows no translation to go stale; a player who switches language later gets the mods' translations, and the
    /// game's for texts the mods changed until the next start.</summary>
    public static bool NoteGameChanges = true;

    /// <summary>Whether there is anything to do: when not, the hooks are not even put in.</summary>
    public static bool Active => Changed.Count > 0 || Texts.Any(t => t != null && t.Count > 0) || KitLanguage >= 0;
    public static int TranslationCount(int lang) => lang >= 0 && lang < Texts.Count ? Texts[lang]?.Values.Sum(v => v.Count) ?? 0 : 0;
    public static int InterfaceCount(int lang) => lang >= 0 && lang < Info.Count && Info[lang] is { } i ? i.Ui.Count + i.UiByPrint.Count + i.Patterns.Count : 0;
    public static int ChangedCount => Changed.Count;
    /// <summary>How the language is written (right to left, shaped by the kit), or null when no mod said.</summary>
    public static LanguageInfo InfoOf(int lang) => lang >= 0 && lang < Info.Count ? Info[lang] : null;

    /// <summary>The loaded mods' fonts (fonts/*.ttf|otf), in mod order.</summary>
    public static readonly List<string> FontFiles = new();
    /// <summary>A font file named as the game's font assets are ("Lora-Bold SDF.ttf") is for the one of that name.</summary>
    public static bool ForOneFont(string path) => Path.GetFileNameWithoutExtension(path).EndsWith(" SDF", StringComparison.OrdinalIgnoreCase);

    public static void Clear()
    {
        FontFiles.Clear();
        Texts.Clear();
        Info.Clear();
        Changed.Clear();
        ByName.Clear();
        KitLanguage = -1;
    }

    /// <summary>The language a lang/ file is for, by its name ("Chinese.json", "Italian.json"), or -1. The game's four
    /// other languages keep their numbers; any other name of 2 to 40 letters (spaces and - allowed inside) is a kit
    /// language and gets the next free number. English needs none.</summary>
    public static int LanguageOf(string fileName)
    {
        var n = Path.GetFileNameWithoutExtension(fileName ?? "").Trim();
        for (int i = 1; i < Names.Count; i++) if (string.Equals(n, Names[i], StringComparison.OrdinalIgnoreCase)) return i;
        if (!KitLanguageNameOk(n)) return -1;
        Names.Add(n);
        return Names.Count - 1;
    }

    /// <summary>A kit language's name: 2 to 40 letters, with spaces or - between them; not English.</summary>
    public static bool KitLanguageNameOk(string n) =>
        n != null && n.Length is >= 2 and <= 40 && char.IsLetter(n[0]) && char.IsLetter(n[^1]) &&
        n.All(c => char.IsLetter(c) || c == ' ' || c == '-') && !n.Equals("English", StringComparison.OrdinalIgnoreCase);

    static Dictionary<string, Dictionary<string, string>> TextsOf(int lang)
    {
        while (Texts.Count <= lang) Texts.Add(null);
        return Texts[lang] ??= new(StringComparer.Ordinal);
    }

    static LanguageInfo InfoFor(int lang)
    {
        while (Info.Count <= lang) Info.Add(null);
        return Info[lang] ??= new LanguageInfo();
    }

    /// <summary>Reads a mod's lang/&lt;Language&gt;.json into the translations, over earlier mods' of the same texts. A bad
    /// file or entry is a problem in <paramref name="rec"/>; it never keeps the mod out.</summary>
    public static void Read(string language, string json, MergeRecord rec)
    {
        int lang = LanguageOf(language);
        if (lang < 0) { rec.Problems.Add($"lang/{language}.json: '{language}' is not a language name (the game's {string.Join(", ", Languages.Skip(1))}, or a name of letters such as Italian); not read"); return; }
        JsonDocument doc;
        try { doc = JsonDocument.Parse(json, StoryMod.JsonOptions); }
        catch (Exception e) { rec.Problems.Add($"lang/{language}.json is not valid JSON ({e.Message}); not read"); return; }
        using (doc)
        {
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("texts", out var list) || list.ValueKind != JsonValueKind.Array)
            { rec.Problems.Add($"lang/{language}.json must be {{\"texts\": [...]}}; not read"); return; }
            string Top(string k) => root.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
            var capitals = Top("capitals");
            if (capitals is "turkish" or "latin") { if (lang >= FirstKitLanguage) InfoFor(lang).DottedI = capitals == "turkish"; }
            else if (capitals != null) rec.Problems.Add($"lang/{language}.json: \"capitals\" is \"turkish\" or \"latin\", not \"{capitals}\"; ignored");
            else if (lang >= FirstKitLanguage && DottedLanguages.Contains(language.Trim())) InfoFor(lang).DottedI ??= true;
            if (root.TryGetProperty("names", out var names))
            {
                if (names.ValueKind != JsonValueKind.Array) rec.Problems.Add($"lang/{language}.json: \"names\" is a list of names; ignored");
                else foreach (var one in names.EnumerateArray())
                    if (one.ValueKind == JsonValueKind.String)
                        foreach (System.Text.RegularExpressions.Match w in System.Text.RegularExpressions.Regex.Matches(one.GetString(), @"\p{L}+")) InfoFor(lang).Names.Add(w.Value);
            }
            if (root.TryGetProperty("lineHeights", out var lh))
            {
                if (lh.ValueKind != JsonValueKind.Object) rec.Problems.Add($"lang/{language}.json: \"lineHeights\" is {{\"a font of the game\": 1.2}}; ignored");
                else foreach (var f in lh.EnumerateObject())
                {
                    if (f.Value.ValueKind == JsonValueKind.Number && f.Value.GetDouble() is >= 0.5 and <= 3 and var by) InfoFor(lang).LineHeights[f.Name.EndsWith(" SDF") ? f.Name : f.Name + " SDF"] = (float)by;
                    else rec.Problems.Add($"lang/{language}.json: \"lineHeights\" of {f.Name} must be a number from 0.5 to 3; ignored");
                }
            }
            var dir = Top("direction"); var shaping = Top("shaping");
            if (dir != null || shaping != null)
            {
                if (lang < FirstKitLanguage) rec.Problems.Add($"lang/{language}.json: \"direction\" and \"shaping\" are for languages the game doesn't have; ignored");
                else
                {
                    var info = InfoFor(lang);
                    if (dir is "rtl" or "ltr") info.RightToLeft = dir == "rtl";
                    else if (dir != null) rec.Problems.Add($"lang/{language}.json: \"direction\" is \"ltr\" or \"rtl\", not \"{dir}\"; ignored");
                    if (shaping is "kit" or "prepared") info.KitShapes = shaping == "kit";
                    else if (shaping != null) rec.Problems.Add($"lang/{language}.json: \"shaping\" is \"kit\" or \"prepared\", not \"{shaping}\"; ignored");
                }
            }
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
            int ui = 0, pat = 0;
            if (root.TryGetProperty("interface", out var uiList))
            {
                if (uiList.ValueKind != JsonValueKind.Array) rec.Problems.Add($"lang/{language}.json: \"interface\" must be a list; not read");
                else
                {
                    i = 0;
                    foreach (var e in uiList.EnumerateArray())
                    {
                        i++;
                        string S(string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
                        var (source, expect, text, match) = (S("source"), S("expect"), S("text"), S("match"));
                        var where = $"lang/{language}.json interface text {i}";
                        if (text == null) { rec.Problems.Add($"{where} has no \"text\"; skipped"); continue; }
                        if (source != null)
                        {
                            if (source.Trim().Length == 0) { rec.Problems.Add($"{where}: an empty \"source\"; skipped"); continue; }
                            InfoFor(lang).Ui[source] = text; ui++;
                            if (InfoFor(lang).DottedI == true) Heading(InfoFor(lang), text, Fingerprint.Text(source));
                        }
                        else if (expect != null)
                        {
                            if (expect.Length != 8) { rec.Problems.Add($"{where}: \"expect\" is not a fingerprint (8 hex digits); skipped"); continue; }
                            InfoFor(lang).UiByPrint[expect.ToLowerInvariant()] = text; ui++;
                            if (InfoFor(lang).DottedI == true) Heading(InfoFor(lang), text, expect.ToLowerInvariant());
                        }
                        else if (match != null)
                        {
                            try
                            {
                                bool split = e.TryGetProperty("split", out var sp) && sp.ValueKind == JsonValueKind.True;
                                InfoFor(lang).Patterns.Add(new UiPattern(new System.Text.RegularExpressions.Regex(match,
                                    System.Text.RegularExpressions.RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(20)), text, split));
                                pat++;
                            }
                            catch (ArgumentException ex) { rec.Problems.Add($"{where}: \"match\" is not a regular expression ({ex.Message}); skipped"); }
                        }
                        else rec.Problems.Add($"{where} says neither \"source\" (the English), \"expect\" (its fingerprint) nor \"match\" (a pattern); skipped");
                    }
                }
            }
            int vals = 0;
            if (root.TryGetProperty("values", out var valueList))
            {
                if (valueList.ValueKind != JsonValueKind.Array) rec.Problems.Add($"lang/{language}.json: \"values\" must be a list; not read");
                else
                {
                    i = 0;
                    foreach (var e in valueList.EnumerateArray())
                    {
                        i++;
                        string S(string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
                        var (variable, source, expect, text) = (S("variable"), S("source"), S("expect"), S("text"));
                        var where = $"lang/{language}.json value {i}";
                        if (text == null) { rec.Problems.Add($"{where} has no \"text\"; skipped"); continue; }
                        if (string.IsNullOrWhiteSpace(variable)) { rec.Problems.Add($"{where} names no \"variable\" (such as \"RiziaDLCText.RoyalJet\"); skipped"); continue; }
                        expect ??= string.IsNullOrWhiteSpace(source) ? null : Fingerprint.Text(source.Trim());
                        if (expect is not { Length: 8 }) { rec.Problems.Add($"{where} doesn't say which English it translates (\"source\", or \"expect\" with its fingerprint); skipped"); continue; }
                        var values = InfoFor(lang).Values;
                        if (!values.TryGetValue(variable.Trim(), out var byPrint)) values[variable.Trim()] = byPrint = new(StringComparer.Ordinal);
                        byPrint[expect.ToLowerInvariant()] = text; vals++;
                    }
                }
            }
            if (ui + pat > 0) InfoFor(lang).Cache.Clear();
            rec.Notes.Add($"lang/{language}.json: {n} translated text(s)" + (ui + pat > 0 ? $", {ui} interface text(s)" + (pat > 0 ? $" and {pat} pattern(s)" : "") : "") + (vals > 0 ? $", {vals} value(s) of variables" : "") +
                (InfoOf(lang) is { RightToLeft: true } li ? $"; right to left, {(li.KitShapes ? "shaped by the kit" : "prepared by the mod")}" : ""));
        }
    }

    static void Add(int lang, string id, string expect, string text)
    {
        var byId = TextsOf(lang);
        if (!byId.TryGetValue(id, out var byFp)) byId[id] = byFp = new(StringComparer.Ordinal);
        byFp[expect] = text;
        if (InfoOf(lang) is { DottedI: true } info) Heading(info, text, expect);
    }

    /// <summary>Languages whose capital i has a dot (İ) and whose dotless ı is I in capitals.</summary>
    static readonly HashSet<string> DottedLanguages = new(StringComparer.OrdinalIgnoreCase) { "Turkish", "Türkçe", "Azerbaijani", "Azeri" };

    /// <summary>Remembers a translation short enough for a heading, for <see cref="Capitals"/>. One that is the English
    /// itself (a name) isn't: LIVIA stays LIVIA.</summary>
    static void Heading(LanguageInfo info, string text, string expect)
    {
        if (text.Length is > 0 and <= 90 && text.AsSpan().IndexOfAny('i', 'ı') >= 0 && Fingerprint.Text(text) != expect) info.Headings.Add(text.Trim());
    }

    static readonly System.Text.RegularExpressions.Regex CapsTagRx = new(@"<(/?)(?:uppercase|allcaps)>|<[A-Za-z/#][^<>\n]*>", System.Text.RegularExpressions.RegexOptions.CultureInvariant | System.Text.RegularExpressions.RegexOptions.IgnoreCase);

    /// <summary>The game writes headings in capitals by itself (a component's capitals style, or &lt;uppercase&gt; tags),
    /// the English way: i becomes I. In a language with a dotted capital (Turkish: "Ekonomi" is "EKONOMİ") the letters are
    /// put right before that. <paramref name="all"/>: the whole text is shown in capitals; otherwise only what is between
    /// the tags. Only the language's own words are touched: a piece that is one of the translations, or that has a letter
    /// English doesn't have; a name or a text still in English keeps its I.</summary>
    public static string Capitals(int lang, string text, bool all)
    {
        if (string.IsNullOrEmpty(text) || InfoOf(lang) is not { DottedI: true } info || text.AsSpan().IndexOfAny('i', 'ı') < 0) return text;
        if (!all && text.IndexOf("<uppercase>", StringComparison.OrdinalIgnoreCase) < 0 && text.IndexOf("<allcaps>", StringComparison.OrdinalIgnoreCase) < 0) return text;
        var sb = new System.Text.StringBuilder(text.Length);
        int pos = 0; bool on = all;
        void Piece(int to)
        {
            var piece = text[pos..to];
            sb.Append(on && Own(info, piece) ? Dotted(info, piece) : piece);
        }
        foreach (System.Text.RegularExpressions.Match m in CapsTagRx.Matches(text))
        {
            Piece(m.Index);
            sb.Append(m.Value);
            pos = m.Index + m.Length;
            if (!all && (m.Value.EndsWith("uppercase>", StringComparison.OrdinalIgnoreCase) || m.Value.EndsWith("allcaps>", StringComparison.OrdinalIgnoreCase))) on = m.Groups[1].Length == 0;
        }
        Piece(text.Length);
        return sb.ToString();
    }

    /// <summary>Whether a text on screen is one of the language's own translations already, as written or in its capitals
    /// (for the list of what is still untranslated; collected at the first call).</summary>
    public static bool Translated(int lang, string text)
    {
        if (InfoOf(lang) is not { } info) return false;
        if (info.Own == null)
        {
            info.Own = new(StringComparer.Ordinal);
            void Put(string t) { t = t.Trim(); if (t.Length is 0 or > 400) return; info.Own.Add(t); if (info.DottedI == true) info.Own.Add(Dotted(info, t)); }
            foreach (var byFp in TextsOf(lang).Values) foreach (var t in byFp.Values) Put(t);
            foreach (var t in info.Ui.Values) Put(t);
            foreach (var t in info.UiByPrint.Values) Put(t);
        }
        return info.Own.Contains(text.Trim());
    }

    /// <summary>i becomes İ and ı becomes I, except in the words of the language file's "names" (ARMADINE INDUSTRIES).</summary>
    static string Dotted(LanguageInfo info, string text)
    {
        if (info.Names.Count == 0) return text.Replace('i', 'İ').Replace('ı', 'I');
        var sb = new System.Text.StringBuilder(text.Length);
        for (int i = 0; i < text.Length;)
        {
            int to = i;
            while (to < text.Length && char.IsLetter(text[to])) to++;
            if (to == i) { sb.Append(text[i++]); continue; }
            var word = text[i..to];
            sb.Append(info.Names.Contains(word) ? word : word.Replace('i', 'İ').Replace('ı', 'I'));
            i = to;
        }
        return sb.ToString();
    }

    static bool Own(LanguageInfo info, string piece) => piece.AsSpan().IndexOfAny("çğıöşüəÇĞİÖŞÜƏ") >= 0 || info.Headings.Contains(piece.Trim());

    /// <summary>At the end of the merge, which kit language is shown. <paramref name="setting"/> is the player's choice
    /// ("language" in StoryMods/.kit-settings.json), or null: a kit language a mod translates into, or "English" for none
    /// (the game's language in Options then decides, as without kit languages). Without a setting, the one kit language
    /// installed; with several, the first by name. Returns what to tell the player, or null.</summary>
    public static string Choose(string setting)
    {
        KitLanguage = -1;
        var installed = Enumerable.Range(FirstKitLanguage, Math.Max(0, Names.Count - FirstKitLanguage))
            .Where(l => TranslationCount(l) > 0 || InterfaceCount(l) > 0).OrderBy(l => Names[l], StringComparer.OrdinalIgnoreCase).ToList();
        if (!string.IsNullOrWhiteSpace(setting))
        {
            setting = setting.Trim();
            if (setting.Equals("English", StringComparison.OrdinalIgnoreCase)) return installed.Count > 0 ? $"Language: English, as set in .kit-settings.json ({string.Join(", ", installed.Select(Name))} installed)." : null;
            var pick = installed.FirstOrDefault(l => Names[l].Equals(setting, StringComparison.OrdinalIgnoreCase), -1);
            if (pick >= 0) { KitLanguage = pick; return $"Language: {Names[pick]}, as set in .kit-settings.json."; }
            if (installed.Count == 0) return $".kit-settings.json asks for {setting}, but no mod translates into it; the game's language is shown.";
            KitLanguage = installed[0];
            return $".kit-settings.json asks for {setting}, which no mod translates into (installed: {string.Join(", ", installed.Select(Name))}); showing {Names[KitLanguage]}.";
        }
        if (installed.Count == 0) return null;
        KitLanguage = installed[0];
        return installed.Count == 1 ? $"Language: {Names[KitLanguage]} (a translation mod; set \"language\": \"English\" in StoryMods/.kit-settings.json to play in English)."
            : $"Language: {Names[KitLanguage]}; also installed: {string.Join(", ", installed.Skip(1).Select(Name))}. Pick one with \"language\" in StoryMods/.kit-settings.json.";
    }

    /// <summary>The language texts are shown in: the kit language when one is chosen, else the game's (Options).</summary>
    public static int Effective(int gameLanguage) => KitLanguage >= 0 ? KitLanguage : gameLanguage;

    /// <summary>An interface text (a menu, a button, a label set by the game's code) in <paramref name="lang"/>, by its
    /// English, or null. Exact first, then without the spaces around it (kept around the translation), then by the
    /// fingerprint of that ("expect" entries), then the
    /// patterns in order (a "split" pattern's groups are looked up as interface texts before they go in). Results,
    /// misses included, are kept for the next time.</summary>
    public static string Interface(int lang, string english)
    {
        if (string.IsNullOrEmpty(english) || InfoOf(lang) is not { } info || info.Ui.Count + info.UiByPrint.Count + info.Patterns.Count == 0) return null;
        if (info.Cache.TryGetValue(english, out var hit)) return hit;
        var r = Lookup(info, english, 0);
        if (info.Cache.Count > 20000) info.Cache.Clear();
        info.Cache[english] = r;
        return r;
    }

    static string Lookup(LanguageInfo info, string english, int depth)
    {
        if (info.Ui.TryGetValue(english, out var t)) return t;
        int s = 0, e = english.Length;
        while (s < e && char.IsWhiteSpace(english[s])) s++;
        while (e > s && char.IsWhiteSpace(english[e - 1])) e--;
        if (s == e) return null;
        var core = s > 0 || e < english.Length ? english[s..e] : english;
        if (!ReferenceEquals(core, english) && info.Ui.TryGetValue(core, out t)) return english[..s] + t + english[e..];
        if (info.UiByPrint.Count > 0 && info.UiByPrint.TryGetValue(Fingerprint.Text(core), out t)) return english[..s] + t + english[e..];
        // The game puts a colon behind some labels itself ("Population" and ":").
        if (core.Length > 1 && core[^1] == ':' && Lookup(info, core[..^1], 2) is { } label) return english[..s] + label + ":" + english[e..];
        if (depth > 1) return null;
        foreach (var p in info.Patterns)
        {
            try
            {
                var m = p.Match.Match(core);
                if (!m.Success || m.Index != 0 || m.Length != core.Length) continue;
                string res;
                if (!p.Split) res = m.Result(p.Text);
                else
                {
                    // the groups' own translations go in: $1 → the translation of what group 1 matched, if there is one
                    res = System.Text.RegularExpressions.Regex.Replace(p.Text, @"\$(\d+)", g =>
                    {
                        int k = int.Parse(g.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture);
                        if (k >= m.Groups.Count) return g.Value;
                        var part = m.Groups[k].Value;
                        return Lookup(info, part, depth + 1) ?? part;
                    });
                }
                return english[..s] + res + english[e..];
            }
            catch (System.Text.RegularExpressions.RegexMatchTimeoutException) { }
        }
        return depth == 0 ? Pieces(info, english) : null;
    }

    static readonly System.Text.RegularExpressions.Regex SlotRx = new(@"\{([^{}]*)\}", System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    public static bool HasValues(int lang) => InfoOf(lang) is { Values.Count: > 0 };

    /// <summary>A text on its way to have its {Set.Variable} slots filled: a slot whose variable holds an English the
    /// language file translates ("values") gets the translation; the others stay for the game to fill.
    /// <paramref name="valueOf"/> reads a variable. The variable itself keeps its English, which the game's rules
    /// compare. Spaces around the value are kept.</summary>
    public static string Slots(int lang, string text, Func<string, string> valueOf)
    {
        if (string.IsNullOrEmpty(text) || text.IndexOf('{') < 0 || InfoOf(lang) is not { Values.Count: > 0 } info) return text;
        return SlotRx.Replace(text, m =>
        {
            if (!info.Values.TryGetValue(m.Groups[1].Value.Trim(), out var byPrint)) return m.Value;
            var value = valueOf(m.Groups[1].Value.Trim());
            if (string.IsNullOrWhiteSpace(value)) return m.Value;
            var core = value.Trim();
            if (!byPrint.TryGetValue(Fingerprint.Text(core), out var t)) return m.Value;
            int s = value.IndexOf(core, StringComparison.Ordinal);
            return value[..s] + t + value[(s + core.Length)..];
        });
    }

    static readonly System.Text.RegularExpressions.Regex TagRx = new(@"<[A-Za-z/#][^<>\n]*>|\n", System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    /// <summary>A text the game put together from rich text tags around its own words ("&lt;uppercase&gt;You&lt;/uppercase&gt; :"):
    /// each piece between the tags and line breaks that is an interface text of its own is translated; null when none is.</summary>
    static string Pieces(LanguageInfo info, string english)
    {
        if (english.IndexOf('<') < 0 && english.IndexOf('\n') < 0) return null;
        var sb = new System.Text.StringBuilder(english.Length + 16);
        int pos = 0; bool any = false;
        foreach (System.Text.RegularExpressions.Match m in TagRx.Matches(english))
        {
            any |= Piece(info, english, pos, m.Index, sb);
            sb.Append(m.Value);
            pos = m.Index + m.Length;
        }
        if (pos == 0) return null;
        any |= Piece(info, english, pos, english.Length, sb);
        return any ? sb.ToString() : null;
    }

    static bool Piece(LanguageInfo info, string s, int from, int to, System.Text.StringBuilder sb)
    {
        var piece = s[from..to];
        bool letters = false;
        foreach (var c in piece) if (char.IsLetter(c)) { letters = true; break; }
        var t = letters ? Lookup(info, piece, 2) : null; // no patterns: a piece is a word or a phrase of the game's own
        sb.Append(t ?? piece);
        return t != null;
    }

    /// <summary>At the end of the merge: the ids of the records lang/ entries name by file and name
    /// (<paramref name="idOf"/>: the record's Id in the merged database, or null).</summary>
    public static void Resolve(Func<string, string, string> idOf)
    {
        foreach (var (lang, file, name, expect, text, rec) in ByName)
        {
            string id = null;
            try { id = idOf(file, name); } catch { }
            if (id == null) rec.Problems.Add($"lang/{Name(lang)}.json: {file} has no record {name}; its translation is not used");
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
        if (lang <= 0 || id == null || text == null) return shown;
        if (lang < Texts.Count && Texts[lang] is { } byId && byId.TryGetValue(id, out var byFp) && byFp.TryGetValue(Fingerprint.Text(text), out var mine)) return mine;
        if (stale && lang < FirstKitLanguage && shown != text && Changed.TryGetValue(id, out var game) && !game.Contains(text)) return text;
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

/// <summary>How a language is written, and its interface texts (lang/&lt;Language&gt;.json's "direction", "shaping",
/// "interface"), the later mod's word winning.</summary>
public sealed class LanguageInfo
{
    /// <summary>Right to left (Arabic, Hebrew, Persian, Urdu): the kit turns on TextMeshPro's right-to-left layout for
    /// texts with letters of those scripts.</summary>
    public bool RightToLeft;
    /// <summary>Whether the kit shapes the texts (joins Arabic letters, puts runs of numbers and Latin letters the right
    /// way round, mirrors brackets); otherwise the mod's texts come prepared for TextMeshPro's right-to-left layout.</summary>
    public bool KitShapes = true;
    /// <summary>Capital i is İ and capital ı is I (<see cref="Localisation.Capitals"/>); null: not said.</summary>
    public bool? DottedI;
    /// <summary>The translations that may be headings, in a language with <see cref="DottedI"/>.</summary>
    public readonly HashSet<string> Headings = new(StringComparer.Ordinal);
    /// <summary>Words of foreign names, which keep a capital I without a dot in a language with <see cref="DottedI"/>.</summary>
    public readonly HashSet<string> Names = new(StringComparer.Ordinal);
    /// <summary>A font of the game ("Oswald-Bold SDF") → how much higher its lines are in this language.</summary>
    public readonly Dictionary<string, float> LineHeights = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>Every translation, for <see cref="Localisation.Translated"/>; null until asked.</summary>
    public HashSet<string> Own;
    /// <summary>English → translation.</summary>
    public readonly Dictionary<string, string> Ui = new(StringComparer.Ordinal);
    /// <summary>Fingerprint of the English (<see cref="Fingerprint.Text"/>) → translation: a mod that doesn't copy the
    /// game's English.</summary>
    public readonly Dictionary<string, string> UiByPrint = new(StringComparer.Ordinal);
    public readonly List<UiPattern> Patterns = new();
    /// <summary>What the game's scripts put into a text's {Set.Variable}: variable → fingerprint of the English → translation.</summary>
    public readonly Dictionary<string, Dictionary<string, string>> Values = new(StringComparer.Ordinal);
    /// <summary>Lookups done (misses too: null).</summary>
    public readonly Dictionary<string, string> Cache = new(StringComparer.Ordinal);
}

public sealed record UiPattern(System.Text.RegularExpressions.Regex Match, string Text, bool Split);
