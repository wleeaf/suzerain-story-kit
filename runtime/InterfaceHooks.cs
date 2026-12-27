using System.Diagnostics;
using HarmonyLib;
using Il2CppTMPro;

namespace ModKit.Runtime;

/// <summary>
/// The game's side of a kit language (<see cref="Localisation.KitLanguage"/>) on screen, through TextMeshPro, which
/// draws every text of the game:
/// <list type="bullet">
/// <item>Interface texts: a text set by the game's code or written in a scene (a button, a label, a menu) is looked up by
/// its English (<see cref="Localisation.Interface"/>) as TextMeshPro takes it in: TMP_Text.ParseInputText, which reads
/// the component's text whenever it changed (set from code, or as the scene had it), and TMP_Text.SetText(string, bool).
/// The translation is put in the component's text, so the game reads it back as its text.</item>
/// <item>Right to left: when the language is written so, a text with right-to-left letters turns on the component's
/// isRightToLeftText, aligns it to the right instead of the left and drops its letter spacing (which would break joined
/// letters), and is shaped (<see cref="RightToLeft.Prepare"/>) unless the mod's texts come prepared. A component that
/// later shows a text without such letters gets its own settings back.</item>
/// <item>Fonts: the mods' fonts/*.ttf|otf become TextMeshPro font assets of their own (dynamic: glyphs are drawn as
/// needed) and are put first in the fallbacks of every font asset the game uses, so a letter the game's font lacks is
/// taken from them before the game's own fallbacks.</item>
/// </list>
/// For translators: a file StoryMods/.interface-texts (made in the last day) hooks the interface even when the kit
/// language has no interface texts yet, and writes every text it is asked for that has no interface translation and
/// only English letters (a text with accented letters or another script is taken as translated already), once, to StoryMods/interface-texts.txt (one text a line, line breaks as \n), so a
/// translation can collect the game's menus, buttons and labels by playing.
/// Hooked only when a kit language is shown. Its cost is counted and written to the log once a minute while texts
/// change (texts looked at, translated, time spent).
/// </summary>
public static class InterfaceHooks
{
    static bool _installed;
    static int _lang = -1;
    static LanguageInfo _info;
    static bool _rtl, _shape, _dotted;
    /// <summary>Components turned right to left by the kit: their own alignment and letter spacing.</summary>
    static readonly Dictionary<IntPtr, (HorizontalAlignmentOptions align, float spacing)> _turned = new();
    static readonly Dictionary<string, (HorizontalAlignmentOptions align, float spacing)> _turnedByName = new(StringComparer.Ordinal);
    static readonly Dictionary<string, string> _shaped = new(StringComparer.Ordinal);
    static readonly HashSet<IntPtr> _fontsSeen = new();
    static readonly List<TMP_FontAsset> _modFonts = new();
    static bool _fontsMade;
    /// <summary>The mods' fonts by file, kept for the session: a mod switched off and on again uses the same.</summary>
    static readonly Dictionary<string, TMP_FontAsset> _byFile = new(StringComparer.Ordinal);
    /// <summary>The game's font assets the kit changed: their own line height, and the fonts put into their fallbacks.</summary>
    static readonly List<(TMP_FontAsset font, float? lineHeight, List<TMP_FontAsset> added)> _changed = new();
    static long _seen, _translated, _ticks, _lastSay = Stopwatch.GetTimestamp();
    static StreamWriter _collect;
    static readonly HashSet<string> _collected = new(StringComparer.Ordinal);

    /// <summary>The language isn't shown any more, until the next merge says so again (ModSwitch): texts are left alone, and
    /// the game's fonts are as they were.</summary>
    internal static void Forget()
    {
        _lang = -1; _info = null; _rtl = _shape = _dotted = false;
        _shaped.Clear();
        foreach (var (font, height, added) in _changed)
        {
            try
            {
                if (font == null) continue;
                if (height is { } h) { var face = font.faceInfo; face.m_LineHeight = h; font.faceInfo = face; }
                if (font.fallbackFontAssetTable is { } table) foreach (var a in added) table.Remove(a);
            }
            catch (Exception e) { Once("fonts back", e); }
        }
        _changed.Clear(); _fontsSeen.Clear(); _modFonts.Clear(); _fontsMade = false;
    }

    public static void Install(string modsDir = null)
    {
        if (Localisation.KitLanguage < 0) return;
        _lang = Localisation.KitLanguage;
        _info = Localisation.InfoOf(_lang);
        _rtl = _info?.RightToLeft == true;
        _shape = _rtl && _info.KitShapes;
        _dotted = _info?.DottedI == true;
        var flag = modsDir == null ? null : Path.Combine(modsDir, ".interface-texts");
        if (_collect == null && flag != null && File.Exists(flag) && DateTime.Now - File.GetLastWriteTime(flag) < TimeSpan.FromDays(1))
        {
            var path = Path.Combine(modsDir, "interface-texts.txt");
            try
            {
                if (File.Exists(path)) foreach (var l in File.ReadAllLines(path)) _collected.Add(l);
                _collect = new StreamWriter(path, true) { AutoFlush = true };
                Plugin.Log.Msg($"Translations: collecting untranslated interface texts in interface-texts.txt ({_collected.Count} already there).");
            }
            catch (Exception e) { Plugin.Log.Warning("Translations: cannot write interface-texts.txt: " + e.Message); }
        }
        if (Localisation.InterfaceCount(_lang) == 0 && !_rtl && !_dotted && _info?.LineHeights.Count is not > 0 && Localisation.FontFiles.Count == 0 && _collect == null) return;
        if (!_installed) { _installed = true; Plugin.PatchInterface(); }
        Plugin.Log.Msg($"Translations: {Localisation.Name(_lang)} on screen: {Localisation.InterfaceCount(_lang)} interface text(s)" +
            (_rtl ? $", right to left ({(_shape ? "shaped by the kit" : "prepared by the mod")})" : "") +
            (Localisation.FontFiles.Count > 0 ? $", {Localisation.FontFiles.Count} font(s) of the mods" : "") + ".");
        Sweep();
    }

    /// <summary>The texts already on screen when the hook came (the main menu is drawn before the mods load), and
    /// those of hidden parts of the scene parsed before: put through the same lookup once, as if they were set now.</summary>
    static void Sweep()
    {
        int n = 0, changed = 0;
        try
        {
            foreach (var t in UnityEngine.Resources.FindObjectsOfTypeAll<TMP_Text>())
            {
                if (t == null || !t.gameObject.scene.IsValid()) continue;
                n++;
                Fonts(t);
                if (t.m_inputSource != TMP_Text.TextInputSources.TextString && t.m_inputSource != TMP_Text.TextInputSources.TextInputBox) continue;
                var text = t.m_text;
                var shown = Capitals(t, Text(text));
                bool turned = t.m_isRightToLeft;
                Direction(t, shown);
                if (shown != text) { t.text = shown; changed++; }
                else if (turned != t.m_isRightToLeft) { t.SetAllDirty(); changed++; }
            }
            Plugin.Log.Msg($"Translations: {changed} of the {n} text(s) already in the scene changed.");
        }
        catch (Exception e) { Once("sweep", e); }
    }

    /// <summary>TMP_Text.ParseInputText: the component's text (when it came from its text field) translated and prepared.</summary>
    internal static void OnParse(TMP_Text t)
    {
        if (_lang < 0) return;
        long at = Stopwatch.GetTimestamp();
        try
        {
            Fonts(t);
            var src = t.m_inputSource;
            if (src != TMP_Text.TextInputSources.TextString && src != TMP_Text.TextInputSources.TextInputBox) return;
            var text = t.m_text;
            var shown = Capitals(t, Text(text));
            if (!ReferenceEquals(shown, text) && shown != text) t.m_text = shown;
            Direction(t, shown);
        }
        catch (Exception e) { Once("parse", e); }
        finally { Count(at); }
    }

    /// <summary>TMP_Text.SetText(string, bool): the text translated and prepared before the component takes it.</summary>
    internal static void OnSetText(TMP_Text t, ref string text)
    {
        if (_lang < 0) return;
        long at = Stopwatch.GetTimestamp();
        try
        {
            var shown = Capitals(t, Text(text));
            text = shown;
            Direction(t, shown);
        }
        catch (Exception e) { Once("set", e); }
        finally { Count(at); }
    }

    static string Capitals(TMP_Text t, string text) => _dotted ? Localisation.Capitals(_lang, text, (t.fontStyle & FontStyles.UpperCase) != 0) : text;

    /// <summary>What to show for an English (or already translated) text.</summary>
    static string Text(string text)
    {
        if (string.IsNullOrEmpty(text)) return text;
        _seen++;
        var ui = Localisation.Interface(_lang, text);
        if (ui != null) { _translated++; text = ui; }
        else if (_collect != null) Collect(text);
        if (_shape && RightToLeft.Has(text))
        {
            if (!_shaped.TryGetValue(text, out var s))
            {
                s = RightToLeft.Prepare(text);
                if (_shaped.Count > 20000) _shaped.Clear();
                _shaped[text] = s;
                _shaped[s] = s; // shaped once: a component that parses the same text again leaves it
            }
            text = s;
        }
        return text;
    }

    /// <summary>An interface text without a translation, for interface-texts.txt: letters, all of them English.</summary>
    static void Collect(string text)
    {
        if (text.Length > 400) return;
        bool latin = false;
        foreach (var c in text)
        {
            if (char.IsLetter(c) && c > 0x7F) return; // accented or another script: already translated, or a name
            if (char.IsLetter(c)) latin = true;
        }
        if (!latin || Localisation.Translated(_lang, text)) return;
        var line = text.Replace("\r", "").Replace("\n", "\\n");
        if (!_collected.Add(line)) return;
        try { _collect.WriteLine(line); } catch { _collect = null; }
    }

    static void Direction(TMP_Text t, string text)
    {
        if (!_rtl) return;
        bool rtl = RightToLeft.Has(text);
        var ptr = t.Pointer;
        if (rtl)
        {
            if (t.m_isRightToLeft) return;
            var own = (t.m_HorizontalAlignment, t.m_characterSpacing);
            _turned[ptr] = own;
            _turnedByName[NameOf(t)] = own;
            t.m_isRightToLeft = true;
            if (t.m_HorizontalAlignment == HorizontalAlignmentOptions.Left) t.m_HorizontalAlignment = HorizontalAlignmentOptions.Right;
            t.m_characterSpacing = 0;
        }
        else if (t.m_isRightToLeft)
        {
            // The game writes nothing right to left, so a component that is turned was turned by the kit: itself, or
            // the one it was copied from (a speaker's name, copied for each line, last showed an Arabic name). A copy's
            // own settings are those of its original, by the object's name.
            if (!_turned.Remove(ptr, out var was) && !_turnedByName.TryGetValue(NameOf(t), out was))
                was = (t.m_HorizontalAlignment, t.m_characterSpacing);
            t.m_isRightToLeft = false;
            t.m_HorizontalAlignment = was.align;
            t.m_characterSpacing = was.spacing;
        }
    }

    /// <summary>A component's object name without Unity's " (Clone)" (the name its copies share).</summary>
    static string NameOf(TMP_Text t)
    {
        try { return (t.gameObject.name ?? "").Replace("(Clone)", "").Trim(); }
        catch { return ""; }
    }

    /// <summary>The mods' fonts, put first in the fallbacks of each font asset the first time a text uses it. A file named
    /// as one of the game's fonts ("Lora-Bold SDF.ttf") goes to that font only, before the others: letters the game's copy
    /// of a typeface lacks, from the same typeface.</summary>
    static void Fonts(TMP_Text t)
    {
        var font = t.font;
        if (font == null || !_fontsSeen.Add(font.Pointer)) return;
        FontsOf(font);
        // the fonts it turns to for bold and italic
        try
        {
            if (Localisation.FontFiles.Count == 0 || font.fontWeightTable is not { } pairs) return;
            foreach (var pair in pairs)
                foreach (var f in new[] { pair.regularTypeface, pair.italicTypeface })
                    if (f != null && _fontsSeen.Add(f.Pointer)) FontsOf(f);
        }
        catch (Exception e) { Once("font weights", e); }
    }

    static void FontsOf(TMP_FontAsset font)
    {
        if (_fontsSeen.Count <= 25) Describe(font);
        if (_info != null && _info.LineHeights.TryGetValue(font.name, out var by))
        {
            var face = font.faceInfo;
            _changed.Add((font, face.m_LineHeight, new()));
            face.m_LineHeight *= by; font.faceInfo = face;
            Plugin.Log.Msg($"Translations: the lines of {font.name} are {by:0.##} times as high ({face.m_LineHeight:0.#}).");
        }
        if (Localisation.FontFiles.Count == 0) return;
        if (!_fontsMade)
        {
            _fontsMade = true;
            foreach (var path in Localisation.FontFiles.Where(p => !Localisation.ForOneFont(p)))
                if (MakeFont(path) is { } fa) _modFonts.Add(fa);
        }
        if (font.name.StartsWith(MadeName, StringComparison.Ordinal)) return;
        var add = Localisation.FontFiles.Where(p => Localisation.ForOneFont(p) && string.Equals(Path.GetFileNameWithoutExtension(p), font.name, StringComparison.OrdinalIgnoreCase))
            .Select(MakeFont).Where(f => f != null).Concat(_modFonts).ToList();
        if (add.Count == 0) return;
        var table = font.fallbackFontAssetTable;
        if (table == null) { table = new Il2CppSystem.Collections.Generic.List<TMP_FontAsset>(); font.fallbackFontAssetTable = table; }
        for (int i = add.Count - 1; i >= 0; i--) table.Insert(0, add[i]);
        _changed.Add((font, null, add));
        if (_fontsSeen.Count <= 25) Plugin.Log.Msg($"Translations: the mods' fonts put first in the fallbacks of {font.name} (now {table.Count}).");
    }

    const string MadeName = "StoryKit ";

    static TMP_FontAsset MakeFont(string path)
    {
        if (_byFile.TryGetValue(path, out var have) && have != null) return have;
        try
        {
            var fa = TMP_FontAsset.CreateFontAsset(path, 0, 90, 9, UnityEngine.TextCore.LowLevel.GlyphRenderMode.SDFAA, 1024, 1024);
            if (fa == null) { Plugin.Log.Warning($"Translations: the font {Path.GetFileName(path)} could not be read; not used."); return null; }
            fa.name = MadeName + Path.GetFileNameWithoutExtension(path);
            UnityEngine.Object.DontDestroyOnLoad(fa);
            _byFile[path] = fa;
            Plugin.Log.Msg($"Translations: font {Path.GetFileName(path)} ready ({fa.faceInfo.familyName}).");
            return fa;
        }
        catch (Exception e) { Plugin.Log.Warning($"Translations: the font {Path.GetFileName(path)} could not be made: {e.Message}"); return null; }
    }

    /// <summary>For the log: a font asset the game draws with, and what it falls back to.</summary>
    static void Describe(TMP_FontAsset font)
    {
        try
        {
            var names = new List<string>();
            var table = font.fallbackFontAssetTable;
            if (table != null) foreach (var f in table) names.Add(f == null ? "null" : f.name);
            Plugin.Log.Msg($"Translations: font {font.name} ({font.atlasPopulationMode}) falls back to {(names.Count == 0 ? "nothing of its own" : string.Join(", ", names))}.");
        }
        catch (Exception e) { Once("font", e); }
    }

    static void Count(long at)
    {
        long now = Stopwatch.GetTimestamp();
        _ticks += now - at;
        if (now - _lastSay < Stopwatch.Frequency * 60) return;
        _lastSay = now;
        Plugin.Log.Msg($"Translations: interface texts so far: {_seen} looked at, {_translated} translated, {_ticks * 1000.0 / Stopwatch.Frequency:0.0} ms in all " +
            $"({(_seen > 0 ? _ticks * 1e6 / Stopwatch.Frequency / _seen : 0):0.0} µs each).");
    }

    /// <summary>For the playtest transcript: the counts so far.</summary>
    public static string Summary() => _installed ? $"{_seen} interface text(s) looked at, {_translated} translated, {_ticks * 1000.0 / Stopwatch.Frequency:0.0} ms" : null;

    static readonly HashSet<string> _said = new();
    static void Once(string where, Exception e)
    {
        if (_said.Add(where)) Plugin.Log.Warning($"Translations ({where}): {e.Message}");
    }

    /// <summary>A diagnostic line about the fonts the game falls back to (TMP_Settings), for the log once.</summary>
    public static void DescribeFallbacks()
    {
        try
        {
            var list = TMP_Settings.fallbackFontAssets;
            var names = new List<string>();
            if (list != null) foreach (var f in list) names.Add(f == null ? "null" : $"{f.name} ({f.atlasPopulationMode})");
            Plugin.Log.Msg($"Translations: TextMeshPro's global fallbacks: {(names.Count == 0 ? "none" : string.Join(", ", names))}; default font {TMP_Settings.defaultFontAsset?.name}.");
        }
        catch (Exception e) { Plugin.Log.Warning("Translations: cannot read TextMeshPro's settings: " + e.Message); }
    }
}

[HarmonyPatch(typeof(TMP_Text), "ParseInputText")]
static class InterfaceOnParse
{
    static void Prefix(TMP_Text __instance) => InterfaceHooks.OnParse(__instance);
}

[HarmonyPatch(typeof(TMP_Text), nameof(TMP_Text.SetText), new[] { typeof(string), typeof(bool) })]
static class InterfaceOnSetText
{
    static void Prefix(TMP_Text __instance, ref string __0) => InterfaceHooks.OnSetText(__instance, ref __0);
}
