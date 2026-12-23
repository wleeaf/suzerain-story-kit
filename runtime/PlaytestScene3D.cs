using System.Text.Json;
using Il2Cpp;
using UnityEngine;
using UnityEngine.InputSystem;

namespace ModKit.Runtime;

/// <summary>
/// The playtest's hand in 3D scenes: playtest.json "scenes3d": a list for each scene as it comes, of objects to click
/// with the game's real mouse, one after another, and "@shot name", "@wait 2", "@hover object", "@escape" (the key),
/// "@modoptions" (the page of the open menu) and "@set key 1" there (its arrows, or its slider),
/// "at 0.1 -0.2 0.75" (a place of the scene), a button by its words,
/// "@checkpoint" (one made, then the escape menu's Load Last Checkpoint). A scene past the last list gets the last
/// list again; without the setting, a scene is ended by its first click that ends it, so a run never hangs in one.
/// </summary>
static class PlaytestScene3D
{
    static List<List<string>> _plans; static int _scene; static Scene3DStage _in; static Queue<string> _todo; static string _press; static int _phase, _frame, _frames; static float _at, _since, _slow;

    /// <summary>"at 0.1 -0.2 0.75": a place of the scene, for what has no name.</summary>
    static StoryKit.Spot Where(string s) { var n = s.Split(' ').Skip(1).Select(x => double.Parse(x, System.Globalization.CultureInfo.InvariantCulture)).ToArray(); return new(n[0], n[1], n[2]); }

    public static void Read(JsonElement r) { if (r.TryGetProperty("scenes3d", out var s)) _plans = s.EnumerateArray().Select(l => l.EnumerateArray().Select(x => x.GetString()).ToList()).ToList(); }

    public static void Update()
    {
        var s = Scene3DBridge.Stage; float now = Time.unscaledTime;
        if (s == null || !s.Ready) { if (s == null) _in = null; return; }
        if (s != _in)
        {
            _in = s; _scene++; _phase = 0; _at = now + 1.2f; _since = now; _frames = 0; _slow = 0;
            _todo = new(_plans is { Count: > 0 } ? _plans[Math.Min(_scene, _plans.Count) - 1] : new List<string> { "@end" });
            Playtest.Say($"== 3D scene {s.Name}");
        }
        _frames++; _slow = Math.Max(_slow, Time.unscaledDeltaTime);
        // A step waits its time and a few frames after the one before, so a slow frame can't put a click before the pointer's move.
        if (now < _at || Time.frameCount < _frame + 5) return;
        _frame = Time.frameCount; _at = now + 0.15f;
        switch (_phase)
        {
            case 1: Playtest.Say($"    click {_press}: pointer on {s.OverName ?? "nothing"}, the game's map sees a panel {UnityEngine.Object.FindObjectOfType<CameraManager>()?.IsPointerOverUi}"); PlaytestCamera.LeftButton(true); _phase = 2; _at = now; return;
            case 2: PlaytestCamera.LeftButton(false); _phase = 3; return;
            case 3: Playtest.Say($"    the scene says: {s.Caption}"); _phase = 0; return;
            case 4: PlaytestCamera.SetKey(Key.Escape, false); _phase = 0; _at = now + 1.2f; return;
        }
        if (_todo.Count == 0) return;
        var what = _todo.Dequeue(); var arg = what.Contains(' ') ? what[(what.IndexOf(' ') + 1)..] : "";
        if (what.StartsWith("@shot")) Playtest.Shot("scene3d_" + (arg == "" ? s.Name : arg));
        else if (what.StartsWith("@wait")) { _at = now + float.Parse(arg, System.Globalization.CultureInfo.InvariantCulture); }
        else if (what == "@speed") Playtest.Say($"    {_frames / Math.Max(.01f, now - _since):0} frames a second, the slowest {_slow * 1000:0} ms");
        else if (what == "@escape") { PlaytestCamera.SetKey(Key.Escape, true); _phase = 4; }
        else if (what == "@modoptions") Playtest.Say("    the menu's Mod Options: " + ModOptions.Press());
        else if (what.StartsWith("@set ")) { var w = what.Split(' '); Playtest.Say($"    {what}: {ModOptions.Turn(w[1], int.Parse(w[2]))}"); }
        else if (what == "@end") { Playtest.Say("    ended by the playtest"); s.Close("playtest"); }
        else if (what == "@checkpoint")
        {
            var pm = UnityEngine.Object.FindObjectOfType<PersistenceManager>(); var esc = UnityEngine.Object.FindObjectOfType<EscapeMenuPanel>(); var gm = UnityEngine.Object.FindObjectOfType<GameManager>();
            pm.CreateCheckpoint(); Playtest.Say("== a checkpoint made and loaded in the middle of the scene"); gm.StartCoroutine(esc.OnLoadLastCheckpointClickCoroutine());
        }
        else
        {
            var name = what.StartsWith("@hover") ? arg : what; var p = name.StartsWith("at ") ? s.PointAt(Where(name)) : s.PointOn(name);
            if (p == null) { Playtest.Say($"    {name}: nowhere on the screen to click it"); return; }
            PlaytestCamera.MouseTo(p.Value); if (!what.StartsWith("@")) { _press = name; _phase = 1; }
        }
    }
}
