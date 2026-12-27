using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// The game's side of <see cref="Localisation"/>: hooks on the three ways the game localizes a record's or node's text
/// (StringExtensions.Localize(text, id, path), Localize(text, "id.path") and LocalizeDynamicField(text, id, path); each
/// shows the translation of "{id}.{path}" in the language chosen in Options, or the text itself when there is none),
/// put in at the end of the merge, and only when a mod ships a translation or changed a game text.
/// The log says once per language what the game itself has for it ("game language Chinese: 0 texts of the game's own
/// translation, …").
/// For research and tests: a file StoryMods/.localisation-keys (made in the last hour) puts the hooks in whatever the
/// mods do and writes every text the game localizes, once, to StoryMods/localisation-keys.txt (key, record text, what
/// is shown), in English too. Its lines may also give the game's own translation texts, "Language&lt;TAB&gt;key&lt;TAB&gt;text"
/// (put into the game's dictionary of that language the first time a text is shown in it: the PC game ships no
/// translation, so this stands in for one), and "nofix" leaves the game's choice as it is, as without the kit (mods'
/// translations still show).
/// </summary>
public static class LocalisationHooks
{
    static bool _installed;
    static int _said = -1;
    static StreamWriter _keys;
    static readonly HashSet<string> _seen = new(StringComparer.Ordinal);
    static bool _noFix;
    /// <summary>Research: the game translation texts to put in, by language (done once each).</summary>
    static readonly Dictionary<int, List<(string key, string text)>> _inject = new();

    /// <summary>The player's kit settings: StoryMods/.kit-settings.json (a name no mod folder can take).</summary>
    public const string SettingsFile = ".kit-settings.json";

    /// <summary>"language" in StoryMods/.kit-settings.json, or null.</summary>
    static string LanguageSetting(string modsDir)
    {
        var path = Path.Combine(modsDir, SettingsFile);
        if (!File.Exists(path)) return null;
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(path), StoryMod.JsonOptions);
            return doc.RootElement.ValueKind == System.Text.Json.JsonValueKind.Object && doc.RootElement.TryGetProperty("language", out var v) &&
                   v.ValueKind == System.Text.Json.JsonValueKind.String ? v.GetString() : null;
        }
        catch (Exception e) { Plugin.Log.Warning($"Translations: {SettingsFile} is not valid JSON ({e.Message}); ignored."); return null; }
    }

    /// <summary>The mods' translations are gone until the next merge (ModSwitch): the game's own texts show.</summary>
    internal static void Forget()
    {
        _said = -1;
        InterfaceHooks.Forget();
    }

    /// <summary>After each merge: the language is chosen among the mods that are on; the hooks go in once.</summary>
    public static void Install(string modsDir)
    {
        var said = Localisation.Choose(LanguageSetting(modsDir));
        if (said != null)
        {
            Plugin.Log.Msg("Translations: " + said);
            if (said.StartsWith(".kit-settings", StringComparison.Ordinal)) Plugin.Problems.Add(new("ModKit Runtime", SettingsFile, said));
        }
        var flag = Path.Combine(modsDir, ".localisation-keys");
        bool research = File.Exists(flag) && DateTime.Now - File.GetLastWriteTime(flag) < TimeSpan.FromHours(1);
        if (!research && !Localisation.Active) return;
        bool first = !_installed;
        _installed = true;
        if (!first) research = _keys != null;   // asked for when the game started, or not at all
        else if (research)
        {
            try
            {
                foreach (var line in File.ReadAllLines(flag))
                {
                    if (line.Trim() == "nofix") { _noFix = true; continue; }
                    var p = line.Split('\t');
                    int l = p.Length == 3 ? Array.FindIndex(Localisation.Languages, x => x == p[0]) : -1;
                    if (l > 0) { if (!_inject.TryGetValue(l, out var list)) _inject[l] = list = new(); list.Add((p[1], p[2])); }
                }
            }
            catch (Exception e) { Plugin.Log.Warning("Translations: cannot read .localisation-keys: " + e.Message); }
            try { _keys = new StreamWriter(Path.Combine(modsDir, "localisation-keys.txt"), false) { AutoFlush = true }; }
            catch (Exception e) { Plugin.Log.Warning("Translations: cannot write localisation-keys.txt: " + e.Message); }
        }
        if (first) Plugin.PatchLocalisation();
        try { InterfaceHooks.Install(modsDir); } catch (Exception e) { Plugin.Log.Warning("Translations: interface texts: " + e.Message); }
        if (first && Localisation.KitLanguage >= 0) InterfaceHooks.DescribeFallbacks();
        Plugin.Log.Msg($"Translations: {(first ? "hooked" : "chosen again")} ({Localisation.ChangedCount} game record(s) and line(s) with texts the mods changed; mods' translations: " +
            string.Join(", ", Enumerable.Range(1, Localisation.LanguageCount - 1).Select(l => $"{Localisation.Name(l)} {Localisation.TranslationCount(l)}")) +
            (research ? $"; writing localisation-keys.txt{(_noFix ? "; nofix: the game's choice is left as it is" : "")}{(_inject.Count > 0 ? $"; {_inject.Values.Sum(v => v.Count)} game translation text(s) to put in" : "")}" : "") + ").");
    }

    /// <summary>The language chosen in Options (LocalizationHelper.Language), as the game reads it; -1 when unknown.</summary>
    static int Language()
    {
        try { return (int)Managers.Instance.OptionsManager.CurrentLanguage; }
        catch { return -1; }
    }

    /// <summary>The language texts are shown in: the kit language, else the one of Options.</summary>
    internal static int Shown() => Localisation.KitLanguage >= 0 ? Localisation.KitLanguage : Localisation.Effective(Language());

    static int GameCount(int lang)
    {
        try
        {
            var d = lang switch
            {
                1 => LocalizationHelper.ChineseDictionary, 2 => LocalizationHelper.JapaneseDictionary,
                3 => LocalizationHelper.CzechDictionary, 4 => LocalizationHelper.BrazilianPortugueseDictionary, _ => null,
            };
            return d?.Count ?? -1;
        }
        catch { return -2; }
    }

    internal static string Pick(string text, string id, string key, string shown)
    {
        try
        {
            int lang = Localisation.Effective(Language());
            if (lang != _said)
            {
                _said = lang;
                var name = Localisation.Name(lang);
                Plugin.Log.Msg(lang <= 0 ? $"Translations: game language {name}." : lang >= Localisation.FirstKitLanguage ?
                    $"Translations: showing {name}, a language of the mods: {Localisation.TranslationCount(lang)} story text(s)." :
                    $"Translations: game language {name}: {GameCount(lang)} texts of the game's own translation (-1: none loaded), " +
                    $"{Localisation.TranslationCount(lang)} of the mods'.");
            }
            if (_inject.Remove(lang, out var put)) Inject(lang, put);
            var result = _noFix ? Localisation.Pick(lang, id, text, shown, stale: false) : Localisation.Pick(lang, id, text, shown);
            if (_keys != null && _seen.Add(key ?? "")) _keys.WriteLine($"{key}\t{Flat(text)}\t{(result == text ? "=" : Flat(result))}");
            return result;
        }
        catch { return shown; }
    }

    /// <summary>Research: texts put into the game's own translation of a language (made when it has none).</summary>
    static void Inject(int lang, List<(string key, string text)> put)
    {
        try
        {
            var d = lang switch
            {
                1 => LocalizationHelper.ChineseDictionary, 2 => LocalizationHelper.JapaneseDictionary,
                3 => LocalizationHelper.CzechDictionary, _ => LocalizationHelper.BrazilianPortugueseDictionary,
            };
            if (d == null)
            {
                d = new Il2CppSystem.Collections.Generic.Dictionary<string, string>();
                switch (lang)
                {
                    case 1: LocalizationHelper.ChineseDictionary = d; break;
                    case 2: LocalizationHelper.JapaneseDictionary = d; break;
                    case 3: LocalizationHelper.CzechDictionary = d; break;
                    default: LocalizationHelper.BrazilianPortugueseDictionary = d; break;
                }
            }
            foreach (var (key, text) in put) d[key] = text;
            Plugin.Log.Msg($"Translations (research): {put.Count} text(s) put into the game's own {Localisation.Languages[lang]} translation, which now has {d.Count}.");
        }
        catch (Exception e) { Plugin.Log.Warning("Translations (research): cannot put texts into the game's translation: " + e.Message); }
    }

    static string Flat(string s) { s = (s ?? "").Replace("\r", "").Replace("\n", "\\n").Replace("\t", " "); return s.Length > 120 ? s[..120] + "…" : s; }
}

[HarmonyPatch(typeof(StringExtensions), nameof(StringExtensions.Localize), new[] { typeof(string), typeof(string), typeof(string) })]
static class LocalizeText
{
    static void Postfix(string text, string id, string path, ref string __result) => __result = LocalisationHooks.Pick(text, id, id + "." + path, __result);
}

[HarmonyPatch(typeof(StringExtensions), nameof(StringExtensions.Localize), new[] { typeof(string), typeof(string) })]
static class LocalizeKey
{
    static void Postfix(string text, string localizationId, ref string __result) =>
        __result = LocalisationHooks.Pick(text, Localisation.IdOfKey(localizationId), localizationId, __result);
}

[HarmonyPatch(typeof(StringExtensions), nameof(StringExtensions.LocalizeDynamicField), new[] { typeof(string), typeof(string), typeof(string) })]
static class LocalizeDynamic
{
    static void Postfix(string text, string id, string path, ref string __result) => __result = LocalisationHooks.Pick(text, id, id + "." + path, __result);
}
