// Speech: reads the lines of conversations aloud with Windows' own voices (SAPI), one voice for the narrator, one for
// women and one for men. F8 (a setting) stops it. Lines come from Story.LineShown; the voices are Windows' COM object
// SAPI.SpVoice, reached by name, so the mod needs no library of its own.
using System.Reflection;
using System.Text.RegularExpressions;

public class Speech : StoryCode
{
    object _voice;                 // SAPI.SpVoice
    readonly Dictionary<string, object> _tokens = new();   // voice descriptions → SAPI voice tokens
    string _narrator, _female, _male, _stopKey;
    bool _readPlayer;
    string _lastId;

    const int Async = 1, PurgeBeforeSpeak = 2, IsNotXml = 16;
    static readonly Regex Tags = new(@"</?[a-z\-]+(=[^>]*)?\s*/?>|\[/?em\d+\]", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex Spaces = new(@"\s+");

    public override void Start()
    {
        if (!Settings.Bool("enabled", true, "Read conversations aloud")) { Log.Info("Switched off in the settings."); return; }
        _narrator = Settings.Text("narratorVoice", "David", "Narrator voice: part of a Windows voice's name (Settings > Time & language > Speech)");
        _female = Settings.Text("femaleVoice", "Zira", "Voice for women: part of a Windows voice's name");
        _male = Settings.Text("maleVoice", "Mark", "Voice for men: part of a Windows voice's name");
        _readPlayer = Settings.Bool("readPlayer", true, "Read the player's own lines");
        _stopKey = Settings.Text("stopKey", "F8", "Key that stops the speech");
        int rate = Math.Clamp(Settings.Int("rate", 0, "Speed, -10 (slow) to 10 (fast)"), -10, 10);
        int volume = Math.Clamp(Settings.Int("volume", 100, "Volume, 0 to 100"), 0, 100);
        if (!Keys.Exists(_stopKey)) { Log.Warn($"There is no key \"{_stopKey}\"; F8 stops the speech."); _stopKey = "F8"; }

        var type = Type.GetTypeFromProgID("SAPI.SpVoice");
        if (type == null) { Log.Warn("This system has no Windows speech (SAPI); nothing will be read."); return; }
        try { _voice = Activator.CreateInstance(type); }
        catch (Exception e) { Log.Warn($"Windows speech can't start here ({e.Message}); nothing will be read."); return; }
        // Wine and Proton have a partial SAPI: each of these may be missing, and speech still works without it.
        Try("the speed", () => Set("Rate", rate));
        Try("the volume", () => Set("Volume", volume));
        Try("the list of voices", () =>
        {
            var voices = Call(_voice, "GetVoices", "", "");
            int count = (int)Get(voices, "Count");
            for (int i = 0; i < count; i++)
            {
                var token = Call(voices, "Item", i);
                _tokens[(string)Call(token, "GetDescription", 0)] = token;
            }
        });
        Log.Info(_tokens.Count > 0 ? $"Voices: {string.Join(", ", _tokens.Keys)}." : "Reading with Windows' default voice.");

        Story.LineShown += Speak;
    }

    void Speak(Line line)
    {
        if (_voice == null || line.Id == _lastId || (line.IsPlayer && !_readPlayer)) return;
        _lastId = line.Id;
        var text = Spaces.Replace(Tags.Replace(line.Text, ""), " ").Trim();
        if (text.Length == 0) return;
        var want = Voices.Narrator.Contains(line.Speaker) || line.Speaker.Length == 0 ? _narrator : Voices.Female.Contains(line.Speaker) ? _female : _male;
        var token = _tokens.FirstOrDefault(t => t.Key.Contains(want, StringComparison.OrdinalIgnoreCase)).Value;
        if (token != null) _voice.GetType().InvokeMember("Voice", BindingFlags.PutRefDispProperty, null, _voice, new[] { token });
        try { Call(_voice, "Speak", text, Async | PurgeBeforeSpeak | IsNotXml); }
        catch (Exception e) { Log.Warn($"Windows speech can't read aloud here ({e.InnerException?.Message ?? e.Message}); reading stops."); _voice = null; }
    }

    public override void Update()
    {
        if (_voice != null && Keys.Pressed(_stopKey)) Call(_voice, "Speak", "", Async | PurgeBeforeSpeak);
    }

    void Try(string what, Action act)
    {
        try { act(); }
        catch (Exception e) { Log.Warn($"Windows speech: {what} can't be set here ({e.Message})."); }
    }

    static object Call(object o, string name, params object[] args) => o.GetType().InvokeMember(name, BindingFlags.InvokeMethod, null, o, args);
    static object Get(object o, string name) => o.GetType().InvokeMember(name, BindingFlags.GetProperty, null, o, null);
    void Set(string name, object value) => _voice.GetType().InvokeMember(name, BindingFlags.SetProperty, null, _voice, new[] { value });
}
