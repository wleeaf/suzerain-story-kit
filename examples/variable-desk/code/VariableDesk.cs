// Variable Desk: a window over the game (Unity's immediate-mode GUI) listing the story's variables, filtered as you
// type, each with its value to change. The API has no windows, so this reaches past it: a small MonoBehaviour of our
// own, registered with the game's runtime (Il2CppInterop's ClassInjector) so Unity calls its OnGUI.
using Il2CppInterop.Runtime.Injection;
using UnityEngine;

public class VariableDesk : StoryCode
{
    internal static VariableDesk Instance;
    string _key;
    bool _open;
    string _filter = "";
    string _lastFilter;
    IReadOnlyList<string> _matches = Array.Empty<string>();
    readonly Dictionary<string, string> _edits = new();
    Vector2 _scroll;
    string _note = "";
    const int MaxRows = 300;

    public override void Start()
    {
        Instance = this;
        _key = Settings.Text("key", "F10", "Key that opens and closes the desk");
        if (!Keys.Exists(_key)) { Log.Warn($"There is no key \"{_key}\"; F10 opens the desk."); _key = "F10"; }
        ClassInjector.RegisterTypeInIl2Cpp<DeskWindow>();
        var holder = new GameObject("StoryKit.VariableDesk");
        UnityEngine.Object.DontDestroyOnLoad(holder);
        holder.hideFlags = HideFlags.HideAndDontSave;
        holder.AddComponent<DeskWindow>();
        bool openInGame = Settings.Bool("openInGame", false, "Open the desk whenever a game starts or loads");
        _filter = Settings.Text("filter", "", "What the desk looks for when it opens");
        Story.GameLoaded += () => { _lastFilter = null; if (openInGame) _open = true; };
        Story.NewGame += () => { _lastFilter = null; if (openInGame) _open = true; };
        Log.Info($"{_key} opens the desk in a game.");
    }

    public override void Update()
    {
        if (Keys.Pressed(_key)) _open = !_open;
    }

    /// <summary>From DeskWindow.OnGUI, every GUI event while the game runs.</summary>
    internal void Draw()
    {
        if (!_open) return;
        float w = Math.Min(640, Screen.width - 40), h = Math.Min(720, Screen.height - 40);
        var box = new Rect(20, 20, w, h);
        GUI.Box(box, "Variable Desk");
        if (!Story.InGame) { GUI.Label(new Rect(36, 52, w - 32, 24), "Start or load a game: variables exist only in a game."); return; }

        GUI.Label(new Rect(36, 50, 60, 24), "Find");
        _filter = GUI.TextField(new Rect(90, 50, w - 86, 24), _filter ?? "");
        if (_filter != _lastFilter)
        {
            _lastFilter = _filter;
            var words = _filter.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            _matches = Vars.Names().Where(n => words.All(x => n.Contains(x, StringComparison.OrdinalIgnoreCase))).Take(MaxRows + 1).ToList();
        }
        int shown = Math.Min(_matches.Count, MaxRows);
        GUI.Label(new Rect(36, 78, w - 32, 22), _matches.Count > MaxRows ? $"The first {MaxRows} matches: type more to narrow them." : $"{shown} variable(s). {_note}");

        var view = new Rect(30, 104, w - 20, h - 92);
        var content = new Rect(0, 0, w - 44, shown * 26);
        _scroll = GUI.BeginScrollView(view, _scroll, content);
        // Only the rows in sight are drawn: a long list stays quick.
        int first = Math.Max(0, (int)(_scroll.y / 26) - 1), last = Math.Min(shown, first + (int)(view.height / 26) + 3);
        for (int i = first; i < last; i++)
        {
            var name = _matches[i];
            float y = i * 26;
            GUI.Label(new Rect(4, y, w * 0.55f, 24), name);
            var value = Shown(Vars.Get(name));
            var text = _edits.TryGetValue(name, out var e) ? e : value;
            var typed = GUI.TextField(new Rect(w * 0.55f + 8, y, w * 0.45f - 110, 24), text);
            if (typed != value) _edits[name] = typed; else _edits.Remove(name);
            if (_edits.ContainsKey(name) && GUI.Button(new Rect(w - 96, y, 48, 24), "Set")) Apply(name, typed);
        }
        GUI.EndScrollView();
    }

    static string Shown(object v) => v switch
    {
        null => "",
        bool b => b ? "true" : "false",
        double d => d.ToString(System.Globalization.CultureInfo.InvariantCulture),
        _ => v.ToString(),
    };

    void Apply(string name, string typed)
    {
        // The new value keeps the variable's kind: a true/false stays one, a number stays a number.
        object now = Vars.Get(name), value;
        if (now is bool)
        {
            if (!bool.TryParse(typed.Trim(), out var b)) { _note = $"{name} is true or false."; return; }
            value = b;
        }
        else if (now is double)
        {
            if (!double.TryParse(typed.Trim(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var d)) { _note = $"{name} is a number."; return; }
            value = d;
        }
        else value = typed;
        Vars.Set(name, value);
        _edits.Remove(name);
        _note = $"{name} = {Shown(Vars.Get(name))}.";
        Log.Info($"Set {name} to {Shown(value)}.");
    }
}

/// <summary>The Unity component that draws the desk; registered with the game at Start.</summary>
public class DeskWindow : MonoBehaviour
{
    public DeskWindow(IntPtr pointer) : base(pointer) { }

    void OnGUI()
    {
        try { VariableDesk.Instance?.Draw(); }
        catch (Exception e) { VariableDesk.Instance?.Log.Error("Desk: " + e.Message); VariableDesk.Instance = null; }
    }
}
