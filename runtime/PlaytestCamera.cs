using System.Runtime.InteropServices;
using Il2Cpp;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.LowLevel;

namespace ModKit.Runtime;

/// <summary>
/// The playtest's camera check (a "pan" action): moves the war map camera the way a player does and says whether it
/// moved. Input goes in as the game's input system sees a real keyboard and mouse (state events queued on the
/// devices, read by the game's own SuzerainControls and MapScroller), so every gate the game puts on camera input
/// counts: UI under the pointer, camera-blocking panels, a scroller following a target. Steps: the pointer to a spot of
/// the map with no UI on it; the wheel in and out (zoom; one way may be at the end of the zoom range); the screen edge
/// towards the target (edge scrolling); a drag with the right button (the game's) over free map; W/A/S/D held, then until the target
/// tile is in the middle of the view (or the camera stops at its bounds); the scroller inside its bounds and the
/// middle of the view on the map picture; then at deployment one unit onto that tile, if a player could click it (the
/// pointer on it, the game's own hover test picks it), and more units one after another (each onto an empty deployable tile in view, the camera
/// moved by the keys before each): after every deployment the view must stay where it was (the game rebuilds and
/// shows the deployment panel after each unit; 0.1.0 put the camera back on the middle tile there), and the keys must
/// still move it (the pointer put back on a spot with no UI under it first, as the game ignores keys over UI). Each step is logged with what blocks the camera, if anything, and where the input system
/// has the pointer; the result goes to playtest/camera-&lt;label&gt;.json.
/// </summary>
static class PlaytestCamera
{
    public static bool Running => _step > 0;

    static int _step;
    static float _t0, _stepAt;
    static string _label, _want;
    static Action<string> _say, _shot;
    static WarTile _target;
    static bool _deploy;
    /// <summary>Units still to deploy after the first, and the deployments checked so far.</summary>
    static int _deploysLeft, _deployNo;
    static Vector3 _beforeDeploy;
    static WarTile _deployed;
    /// <summary>The click test before the first deployment: points on the target tile to put the pointer on.</summary>
    static List<Vector2> _clickPts;
    static int _clickIdx;
    static bool _clickOk, _homed;
    static string _clickNote;
    static Vector3 _start, _last;
    static readonly List<string> _fails = new();
    static readonly Dictionary<string, object> _result = new();
    static string _dir;

    static CameraManager Cam => Managers.Instance?.cameraManager;
    static MapScroller Scroller => Cam?.mapScroller;
    static Vector3 Pos => Scroller != null ? Scroller.transform.position : Vector3.zero;
    /// <summary>The point of the table in the middle of the view: what a player sees move. (A drag moves the virtual
    /// camera, MapScroller.ClickDragMovement → CameraManager.SetVirtualCameraDiffPosition, not the scroller.)</summary>
    static Vector3 Look => ViewPoint(0.5f, 0.5f) ?? Pos;
    static Vector2 _keyDir;
    static string KeyNames(Vector2 d) => (d.y > 0 ? "W" : d.y < 0 ? "S" : "") + (d.x > 0 ? "D" : d.x < 0 ? "A" : "");
    static string V(Vector3 v) => FormattableString.Invariant($"({v.x:0.###}, {v.z:0.###})");

    /// <summary>Starts the check. want: a tile name, or "front" (the deployable front tile farthest from the middle of
    /// the view). deploy: put a unit on that tile at the end (the deployment panel must be showing).</summary>
    public static void Start(string label, string want, bool deploy, int deploys, string dir, Action<string> say, Action<string> shot)
    {
        _label = label; _want = string.IsNullOrWhiteSpace(want) ? "front" : want.Trim(); _deploy = deploy; _dir = dir;
        _deploysLeft = Math.Max(0, deploys - 1); _deployNo = 0;
        _say = say; _shot = shot; _fails.Clear(); _result.Clear(); _probed = false; _notches = 0; _keyDir = Vector2.zero;
        _clickPts = null; _homed = false;
        _step = 1; _t0 = _stepAt = Time.realtimeSinceStartup;
        _say($"Camera check {_label}: {Blockers()}");
        _result["before"] = Blockers();
    }

    /// <summary>One frame of the check; returns false when it is over.</summary>
    public static bool Tick()
    {
        if (_step == 0) return false;
        float now = Time.realtimeSinceStartup, dt = now - _stepAt;
        try
        {
            switch (_step)
            {
                case 1:   // nothing pressed, the pointer on a free spot of the map (no UI under it); the target
                    ReleaseAll();
                    _home = FreeSpot(new Vector2(0.5f, 0.5f)) ?? new Vector2(Screen.width / 2f, Screen.height / 2f);
                    MouseTo(_home);
                    _target = PickTarget();
                    if (_target == null) { Fail("no target tile (" + _want + ")"); Finish(); return false; }
                    _say($"  target tile {_target.name}: at viewport {Vp(_target)}; scroller at {V(Pos)}; bounds [{Scroller.bounds.min.x:0.###}..{Scroller.bounds.max.x:0.###}, {Scroller.bounds.min.z:0.###}..{Scroller.bounds.max.z:0.###}]; pointer at {_home}");
                    _shot($"camera-{_label}-start");
                    Next(now); return true;
                case 2:   // the wheel: three notches in
                    if (dt < 0.3f) return true;
                    if (!_probed)
                    {
                        // Where the game's input system has the pointer now, and what it takes the player's input to be.
                        _probed = true;
                        _say("  input: " + InputInfo());
                        _result["input"] = InputInfo();
                    }
                    if (_notches == 0) _zoom0 = Zoom();
                    if (_notches < 3) { Scroll(120f); _notches++; _stepAt = now; return true; }
                    _notches = 0; Next(now); return true;
                case 3:
                    if (dt < 1.0f) return true;
                    {
                        float z = Zoom();
                        _zoomIn = Math.Abs(z - _zoom0) > Math.Max(1e-5f, Math.Abs(_zoom0) * 0.01f);
                        _result["zoom in"] = FormattableString.Invariant($"{_zoom0:0.#####} -> {z:0.#####}");
                        _say(FormattableString.Invariant($"  zoom (wheel, 3 notches in): view size {_zoom0:0.#####} -> {z:0.#####}{(_zoomIn ? "" : " (unchanged: at the closest zoom, or the wheel did not reach the camera)")}"));
                        _zoom0 = z;
                    }
                    Next(now); return true;
                case 4:   // and back out
                    if (dt < 0.3f) return true;
                    if (_notches < 3) { Scroll(-120f); _notches++; _stepAt = now; return true; }
                    _notches = 0; Next(now); return true;
                case 5:   // the screen edge towards the target (or any edge with no UI on it)
                    if (dt < 1.0f) return true;
                    {
                        float z = Zoom();
                        bool outOk = Math.Abs(z - _zoom0) > Math.Max(1e-5f, Math.Abs(_zoom0) * 0.01f);
                        _result["zoom out"] = FormattableString.Invariant($"{_zoom0:0.#####} -> {z:0.#####}");
                        // One of the two can be at its end of the zoom range; the wheel works if the other moved.
                        _say(FormattableString.Invariant($"  zoom (3 notches out): view size {_zoom0:0.#####} -> {z:0.#####}; zoom {(_zoomIn || outOk ? "PASS" : "FAIL")}"));
                        if (!_zoomIn && !outOk) Fail($"zoom: the wheel did not change the view either way ({Short()})");
                    }
                    _start = Look;
                    _edge = Edge();
                    if (_edge == null) { _say("  edge scroll: every screen edge has UI on it; not tried"); _step = 7; _stepAt = now; return true; }
                    MouseTo(_edge.Value);
                    Next(now); return true;
                case 6:
                    if (dt < 1.0f) return true;
                    _say("  input at the edge: " + InputInfo());
                    MouseTo(_home);
                    Moved($"edge scroll (pointer at {_edge.Value}, 1 s)", _start);
                    Next(now); return true;
                case 7:   // drag: right button down on the map, a fifth of the screen towards the target's opposite side
                    if (dt < 0.4f) return true;
                    _drag = DragPath();
                    if (_drag == null) { _say("  drag: no free path on the map; not tried"); _step = 10; _stepAt = now; return true; }
                    MouseTo(_drag.Value.from);
                    Next(now); return true;
                case 8:
                    if (dt < 0.2f) return true;
                    _start = Look;
                    Button(true);
                    Next(now); return true;
                case 9:
                    {
                        float k = Math.Min(1f, dt / 0.6f);
                        MouseTo(Vector2.Lerp(_drag.Value.from, _drag.Value.to, k));
                        if (k < 1f || dt < 0.8f) return true;
                        _say("  input in the drag: " + InputInfo());
                        Button(false);
                        Moved($"drag ({_drag.Value.from} to {_drag.Value.to}, right button)", _start);
                        MouseTo(_home);
                        Next(now); return true;
                    }
                case 10:  // the keys (the game's Move action is W/A/S/D): 0.6 s one way, towards the target or where there is room
                    {
                        if (_keyDir == Vector2.zero && !PointerHome(dt)) return true;
                        if (_keyDir == Vector2.zero)
                        {
                            var vp0 = Vp(_target);
                            float tx = vp0.x > 0.6f ? 1 : vp0.x < 0.4f ? -1 : 0, ty = vp0.y > 0.6f ? 1 : vp0.y < 0.4f ? -1 : 0;
                            if (tx == 0 && ty == 0)
                            {
                                // The target is in the middle already: the way the scroller has most room (its x and z
                                // are the view's right and up, the table being turned under 10 degrees).
                                var bb = Scroller.bounds; var q = Pos;
                                var room = new[] { (new Vector2(1, 0), bb.max.x - q.x), (new Vector2(-1, 0), q.x - bb.min.x), (new Vector2(0, 1), bb.max.z - q.z), (new Vector2(0, -1), q.z - bb.min.z) };
                                _keyDir = room.OrderByDescending(r => r.Item2).First().Item1;
                            }
                            else _keyDir = new Vector2(tx, ty);
                            _start = Look; _stepAt = now;
                            Keys(_keyDir.x, _keyDir.y);
                            return true;
                        }
                        if (dt < 0.45f) return true;
                        if (dt < 0.6f) { if (!_heldSaid) { _heldSaid = true; _say("  input with the keys held: " + InputInfo()); } return true; }
                        _heldSaid = false;
                        Keys(0, 0);
                        Moved($"keys ({KeyNames(_keyDir)} held 0.6 s)", _start);
                        _keyDir = Vector2.zero;
                        Next(now); return true;
                    }
                case 11:  // then the keys until the target is in the middle of the view (or the camera stops at its bounds)
                    {
                        if (dt < 0.2f) { _keysAt = _movedAt = now; _start = _last = Look; return true; }
                        var vp = Vp(_target);
                        bool centred = vp.z > 0 && Math.Abs(vp.x - 0.5f) < 0.15f && Math.Abs(vp.y - 0.5f) < 0.15f;
                        float x = vp.x > 0.6f ? 1 : vp.x < 0.4f ? -1 : 0, y = vp.y > 0.6f ? 1 : vp.y < 0.4f ? -1 : 0;
                        if ((Look - _last).magnitude > 0.005f) { _last = Look; _movedAt = now; }
                        bool stuck = now - _keysAt > 2f && now - _movedAt > 0.75f;
                        if (centred || stuck || dt > 20f || (x == 0 && y == 0))
                        {
                            Keys(0, 0);
                            bool inView = InView(vp);
                            _result["target"] = _target.name;
                            _result["targetViewport"] = FormattableString.Invariant($"{vp.x:0.###}, {vp.y:0.###}");
                            _say($"  target {_target.name} at viewport {Vp(_target)} after {dt:0.0} s of keys{(stuck ? " (the camera stopped at its bounds)" : "")}: {(inView ? "in view PASS" : "not in view FAIL")}");
                            if (!inView) Fail($"the target tile {_target.name} never came into view ({Short()})");
                            Next(now); return true;
                        }
                        Keys(x, y);
                        return true;
                    }
                case 12:  // the view stays on the map: the scroller in its bounds, the middle of the view on the picture
                    {
                        var b = Scroller.bounds;
                        var p = Pos;
                        bool inBounds = p.x >= b.min.x - 1e-3f && p.x <= b.max.x + 1e-3f && p.z >= b.min.z - 1e-3f && p.z <= b.max.z + 1e-3f;
                        var pic = WarMapBridge.PictureCorners();
                        var c = ViewPoint(0.5f, 0.5f);
                        bool onPic = pic == null || (c != null && InPolygon(pic, c.Value));
                        int on = 0, n = 0;
                        if (pic != null)
                            foreach (var vx in new[] { 0.1f, 0.5f, 0.9f }) foreach (var vy in new[] { 0.1f, 0.5f, 0.9f })
                            { n++; var q = ViewPoint(vx, vy); if (q != null && InPolygon(pic, q.Value)) on++; }
                        _result["viewOnPicture"] = pic == null ? "the game's map" : $"{on}/{n}";
                        _say($"  scroller {V(p)} inside its bounds [{b.min.x:0.###}..{b.max.x:0.###}, {b.min.z:0.###}..{b.max.z:0.###}]: {(inBounds ? "PASS" : "FAIL")}; " +
                            $"middle of the view {(c == null ? "?" : V(c.Value))} on the map picture: {(onPic ? "PASS" : "FAIL")}" + (pic == null ? " (the game's own map)" : $" ({on} of {n} points across the view on the picture)"));
                        if (!inBounds) Fail("the scroller left its bounds");
                        if (!onPic) Fail("the middle of the view left the map picture");
                        _shot($"camera-{_label}-panned");
                    }
                    Next(now); return true;
                case 13:  // deployment: a unit onto the target tile, as a click on it would
                    {
                        if (!_deploy) { Finish(); return false; }
                        if (_clickPts == null && dt < 0.5f) return true;
                        // Could a player click the tile? The pointer onto it, a moment for the game's own hover test
                        // (WarTileRaycaster.HoverRaycast: every hit along the ray, the tile whose mask is opaque at the
                        // hit, nothing while the pointer is over UI), then ask the tile; a few points on it in turn.
                        if (_clickPts == null)
                        {
                            // As a player does: a unit chosen in the panel first (the game's hover enters a tile at the
                            // deployment only if the chosen unit can deploy there), then the pointer onto the tile.
                            _clickPts = SelectUnitFor(_target) ? ClickPoints(_target) : new List<Vector2>();
                            _clickIdx = -1; _clickOk = false; _clickNote = _clickPts.Count == 0 ? "no available unit can deploy there" : null;
                        }
                        else
                        {
                            if (now - _stepAt < 0.3f) return true;
                            bool hov = false;
                            try { hov = _target.IsHoveringOverTile(); } catch { }
                            if (hov) { _clickOk = true; _clickNote = $"the game hovers {_target.name} with the pointer at {_clickPts[_clickIdx]}"; }
                            else _clickNote = $"the game hovers {HoveredTile()} with the pointer at {_clickPts[_clickIdx]} (under it: {UnderPointer()}; {CursorGates()})";
                        }
                        if (!_clickOk && ++_clickIdx < _clickPts.Count) { MouseTo(_clickPts[_clickIdx]); _stepAt = now; return true; }
                        if (_clickPts.Count == 0) _clickNote ??= "no point of it on screen free of UI";
                        _clickPts = null;
                        MouseTo(_home);
                        _beforeDeploy = Look;
                        _deployed = Deploy(_target, _clickOk, _clickNote) ? _target : null;
                        if (_deployed == null) { Finish(); return false; }
                        Next(now); return true;
                    }
                case 14:  // the view stays where it was after the deployment (the game shows the panel again)
                    if (dt < 1.5f) return true;
                    Stayed(now);
                    if (_deploysLeft <= 0) { Finish(); return false; }
                    _keyDir = Vector2.zero;
                    Next(now); return true;
                case 15:  // the keys move the camera again (somewhere the player leaves it), 0.5 s the way with most room
                    {
                        if (_keyDir == Vector2.zero && !PointerHome(dt)) return true;
                        if (_keyDir == Vector2.zero)
                        {
                            var bb = Scroller.bounds; var q = Pos;
                            var room = new[] { (new Vector2(1, 0), bb.max.x - q.x), (new Vector2(-1, 0), q.x - bb.min.x), (new Vector2(0, 1), bb.max.z - q.z), (new Vector2(0, -1), q.z - bb.min.z) };
                            _keyDir = room.OrderByDescending(r => r.Item2).First().Item1;
                            _start = Look; _stepAt = now;
                            Keys(_keyDir.x, _keyDir.y);
                            return true;
                        }
                        if (dt < 0.5f) return true;
                        Keys(0, 0);
                        Moved($"keys before deployment {_deployNo + 1} ({KeyNames(_keyDir)} held 0.5 s)", _start);
                        _keyDir = Vector2.zero;
                        Next(now); return true;
                    }
                case 16:  // the next unit onto an empty deployable tile in view
                    {
                        if (dt < 0.8f) return true;
                        var t = NextDeployTile();
                        if (t == null) { _say("  no further empty deployable tile in view (or no unit left): deployments done"); Finish(); return false; }
                        _beforeDeploy = Look;
                        _deployed = Deploy(t, null, null) ? t : null;
                        if (_deployed == null) { Finish(); return false; }
                        _deploysLeft--;
                        _step = 14; _stepAt = now; return true;
                    }
            }
        }
        catch (Exception e) { Fail("step " + _step + ": " + e.Message); ReleaseAll(); Finish(); return false; }
        return true;
    }

    static float _zoom0, _keysAt, _movedAt;
    static bool _probed, _zoomIn, _heldSaid;
    static int _notches;
    static Vector2 _home;
    static Vector2? _edge;
    static (Vector2 from, Vector2 to)? _drag;

    static bool InView(Vector3 vp) => vp.z > 0 && vp.x > 0.05f && vp.x < 0.95f && vp.y > 0.05f && vp.y < 0.95f;

    static void Next(float now) { _step++; _stepAt = now; _homed = false; }

    /// <summary>The pointer back on a spot of the map with no UI under it before the keys: the game ignores them while
    /// the pointer is over UI, and as the map moves a tile's status icon can come under a pointer left still (run S1,
    /// 2026-12-15: Fort Moridia's fort icon). True once the pointer has had a moment there.</summary>
    static bool PointerHome(float dt)
    {
        if (!_homed)
        {
            _homed = true;
            if (OverUi(_home))
            {
                var f = FreeSpot(new Vector2(0.5f, 0.5f));
                if (f != null) { _say($"  UI under the pointer at {_home}: the pointer to {f.Value}"); _home = f.Value; }
            }
            MouseTo(_home);
            return false;
        }
        return dt >= 0.25f;
    }

    /// <summary>The pointer as the input system has it (against where the check put it), the devices, and the
    /// game's input type (drag needs mouse and keyboard).</summary>
    static string InputInfo()
    {
        var parts = new List<string>();
        try
        {
            var m = Mouse.current;
            parts.Add(m == null ? "no mouse" : FormattableString.Invariant($"mouse #{m.deviceId} at {m.position.ReadValue()} (put at {_last2D}), right button {(m.rightButton.isPressed ? "down" : "up")}, scroll {m.scroll.ReadValue()}"));
            var k = Keyboard.current;
            parts.Add(k == null ? "no keyboard" : $"keyboard #{k.deviceId} {(k.enabled ? "enabled" : "disabled")}");
            var names = new List<string>();
            foreach (var d in InputSystem.devices) names.Add($"{d.name}#{d.deviceId}{(d.enabled ? "" : " (disabled)")}");
            parts.Add("devices " + string.Join(", ", names));
            var gm = GameManager.Instance;
            if (gm != null) parts.Add($"input type {gm.GetCurrentInputType()}");
            if (k != null)
            {
                var down = new List<string>();
                foreach (var key in k.allKeys) if (key != null && key.isPressed) down.Add(key.name);
                parts.Add("keys down [" + string.Join(" ", down) + "]");
            }
            var sc = Scroller;
            if (sc != null) parts.Add(FormattableString.Invariant($"scroller: move axis {sc.gamepadKeyboardMovementAxis}, movement {sc.currentMovementType}, drag origin {sc.dragOrigin}, should drag {sc.shouldDrag}, dragging {sc.dragging}"));
            parts.Add($"input update mode {InputSystem.settings.updateMode}");
            parts.Add($"run in background {Application.runInBackground}, background behaviour {InputSystem.settings.backgroundBehavior}");
        }
        catch (Exception e) { parts.Add("? " + e.Message); }
        return string.Join("; ", parts);
    }

    static Vector2 _last2D;

    static void Moved(string what, Vector3 from)
    {
        var to = Look;
        var d = (to - from).magnitude;
        // The camera sways a little on its own (MapCamera.UpdateIdleMotion, about 0.002): a move is more than that.
        bool ok = d > 0.01f;
        _result[what] = FormattableString.Invariant($"{V(from)} -> {V(to)} ({d:0.####})");
        _say(FormattableString.Invariant($"  {what}: middle of the view {V(from)} -> {V(to)}, moved {d:0.####} {(ok ? "PASS" : "FAIL")}"));
        if (!ok) Fail($"{what}: the camera did not move ({Short()})");
    }

    /// <summary>Screen points (pixels) with no UI under them, near the given viewport point first.</summary>
    static Vector2? FreeSpot(Vector2 near)
    {
        var cands = new List<Vector2>();
        for (float r = 0; r <= 0.4f; r += 0.1f)
            foreach (var (dx, dy) in new[] { (0f, 0f), (1f, 0f), (0f, 1f), (-1f, 0f), (0f, -1f), (1f, 1f), (-1f, 1f), (1f, -1f), (-1f, -1f) })
            {
                var v = new Vector2(near.x + dx * r, near.y + dy * r);
                if (v.x < 0.05f || v.x > 0.95f || v.y < 0.05f || v.y > 0.95f) continue;
                cands.Add(new Vector2(v.x * Screen.width, v.y * Screen.height));
                if (r == 0) break;
            }
        foreach (var c in cands) if (!OverUi(c)) return c;
        return null;
    }

    /// <summary>An edge point for edge scrolling with no UI on it: towards the target first.</summary>
    static Vector2? Edge()
    {
        var vp = Vp(_target);
        float w = Screen.width, h = Screen.height;
        var edges = new List<(Vector2 p, float score)>
        {
            (new Vector2(w - 2, h / 2), vp.x - 0.5f), (new Vector2(1, h / 2), 0.5f - vp.x),
            (new Vector2(w / 2, h - 2), vp.y - 0.5f), (new Vector2(w / 2, 1), 0.5f - vp.y),
        };
        foreach (var (p, _) in edges.OrderByDescending(e => e.score))
        {
            // along the edge, a point with no UI on it
            for (float f = 0.5f; f >= 0.2f; f -= 0.1f)
                foreach (var g in new[] { f, 1 - f })
                {
                    var q = p.x <= 2 || p.x >= w - 2 ? new Vector2(p.x, g * h) : new Vector2(g * w, p.y);
                    if (!OverUi(q)) return q;
                }
        }
        return null;
    }

    /// <summary>A drag on the map with no UI on its path, pulling the view towards the target (the map follows the
    /// pointer, so the pointer moves away from the target's side).</summary>
    static (Vector2 from, Vector2 to)? DragPath()
    {
        var vp = Vp(_target);
        var dir = new Vector2(0.5f - vp.x, 0.5f - vp.y);
        if (dir.sqrMagnitude < 1e-6f) dir = new Vector2(1, 0);
        dir.Normalize();
        foreach (var d in new[] { dir, new Vector2(dir.y, -dir.x), new Vector2(-dir.y, dir.x), -dir })
        {
            var len = new Vector2(d.x * Screen.width, d.y * Screen.height) * 0.2f;
            foreach (var from in new[] { _home, new Vector2(Screen.width * 0.5f, Screen.height * 0.5f) - len / 2 })
            {
                var to = from + len;
                bool free = true;
                for (int i = 0; i <= 4 && free; i++) { var q = Vector2.Lerp(from, to, i / 4f); free = q.x > 4 && q.x < Screen.width - 4 && q.y > 4 && q.y < Screen.height - 4 && !OverUi(q); }
                if (free) return (from, to);
            }
        }
        return null;
    }

    static bool OverUi(Vector2 screen)
    {
        try
        {
            var es = UnityEngine.EventSystems.EventSystem.current;
            if (es == null) return false;
            var ped = new UnityEngine.EventSystems.PointerEventData(es) { position = screen };
            var hits = new Il2CppSystem.Collections.Generic.List<UnityEngine.EventSystems.RaycastResult>();
            es.RaycastAll(ped, hits);
            foreach (var h in hits) if (h.gameObject != null && h.gameObject.layer == 5) return true;   // the UI layer
            return false;
        }
        catch { return false; }
    }

    /// <summary>What blocks the camera, in short.</summary>
    static string Short()
    {
        try
        {
            var cam = Cam; var sc = Scroller;
            var tgt = sc?.currentTargetTransform;
            return $"scroller {(tgt != null ? "follows " + tgt.name : "free")}, blocked by UI {cam?.IsBlockedByUi()}, pointer over UI {cam?.IsPointerOverUi}{UnderPointer()}";
        }
        catch (Exception e) { return e.Message; }
    }

    static void Fail(string s) => _fails.Add(s);

    static void Finish()
    {
        ReleaseAll();
        _step = 0;
        _result["after"] = Blockers();
        _result["failures"] = _fails.ToList();
        _result["pass"] = _fails.Count == 0;
        _say(_fails.Count == 0 ? $"Camera check {_label}: PASS" : $"Camera check {_label}: FAIL: {string.Join("; ", _fails)}");
        try { File.WriteAllText(Path.Combine(_dir, $"camera-{_label}.json"), System.Text.Json.JsonSerializer.Serialize(_result, Files.JsonIndented)); } catch { }
    }

    /// <summary>The target: a named tile, or the empty deployable front tile farthest from the middle of the view.</summary>
    static WarTile PickTarget()
    {
        var tiles = Managers.Instance?.WarTileManager?.allTiles?.ToArray().Where(t => t != null && t.gameObject.activeInHierarchy).ToList() ?? new();
        if (_want != "front") return tiles.FirstOrDefault(t => t.currentWarTileData?.tileName == _want || t.name == _want || t.name == "Tile_" + _want);
        var dp = UnityEngine.Object.FindObjectOfType<WarDeploymentPanel>();
        var u = dp?.availableDeploymentUnits?.ToArray().FirstOrDefault(x => x != null);
        if (dp != null && u != null) dp.OnDeploymentUnitSelected(u);
        var front = tiles.Where(t => t.IsBorderTile() && t.GetCurrentToken() == null).ToList();
        if (u != null) { var ok = front.Where(t => t.IsInitialDeploymentTile() && t.IsSelectedDeploymentUnitDeployableToTile()).ToList(); if (ok.Count > 0) front = ok; }
        try { dp?.CancelUnitDeployment(); } catch { }
        // On a war turn every front tile may be held: then the tile farthest from the middle of the view.
        if (front.Count == 0) front = tiles;
        return front.OrderByDescending(t => { var v = Vp(t); return Math.Abs(v.x - 0.5f) + Math.Abs(v.y - 0.5f); }).FirstOrDefault();
    }

    static Vector3 Vp(WarTile t) => Camera.main != null ? Camera.main.WorldToViewportPoint(t.transform.position) : Vector3.zero;

    /// <summary>Where a viewport point meets the table (the plane at the target tile's height).</summary>
    static Vector3? ViewPoint(float vx, float vy)
    {
        var cam = Camera.main;
        if (cam == null) return null;
        var ray = cam.ViewportPointToRay(new Vector3(vx, vy, 0));
        float h = _target != null ? _target.transform.position.y : 0;
        if (Math.Abs(ray.direction.y) < 1e-5f) return null;
        float k = (h - ray.origin.y) / ray.direction.y;
        return ray.origin + ray.direction * k;
    }

    static bool InPolygon(List<(float x, float z)> ring, Vector3 p)
    {
        int sgn = 0;
        for (int i = 0; i < ring.Count; i++)
        {
            var a = ring[i]; var b = ring[(i + 1) % ring.Count];
            var cr = (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
            int s = Math.Sign(cr);
            if (s == 0) continue;
            if (sgn == 0) sgn = s; else if (s != sgn) return false;
        }
        return true;
    }

    /// <summary>How much of the table the view takes in: the orthographic size, or the field of view.</summary>
    static float Zoom()
    {
        var cam = Camera.main;
        if (cam == null) return 0;
        return cam.orthographic ? cam.orthographicSize : cam.fieldOfView;
    }

    /// <summary>A unit onto a tile, as a click there would (the game's WarDeploymentPanel.DeployToken, which rebuilds
    /// and shows the panel); with <paramref name="click"/> the tile must be on screen and a click on it land on it.</summary>
    /// <summary>Points on a tile where a player would click it, in pixels: the middle of the tile as drawn (its
    /// collider's bounds), then towards its corners; only points on screen with no UI over them.</summary>
    static List<Vector2> ClickPoints(WarTile tile)
    {
        var pts = new List<Vector2>();
        var cam = Camera.main;
        if (cam == null || tile == null) return pts;
        var col = tile.GetComponentInChildren<Collider>();
        var b = col != null ? col.bounds : new Bounds(tile.transform.position, Vector3.zero);
        var top = new Vector3(b.center.x, b.max.y, b.center.z);
        foreach (var (fx, fz) in new[] { (0f, 0f), (0.3f, 0f), (-0.3f, 0f), (0f, 0.3f), (0f, -0.3f), (0.3f, 0.3f), (-0.3f, -0.3f), (0.3f, -0.3f), (-0.3f, 0.3f) })
        {
            var w = top + new Vector3(fx * b.size.x, 0, fz * b.size.z);
            var vp = cam.WorldToViewportPoint(w);
            if (!InView(vp)) continue;
            var px = new Vector2(vp.x * Screen.width, vp.y * Screen.height);
            if (!OverUi(px)) pts.Add(px);
        }
        return pts;
    }

    /// <summary>Chooses in the deployment panel the first available unit that can deploy to the tile.</summary>
    static bool SelectUnitFor(WarTile tile)
    {
        var dp = UnityEngine.Object.FindObjectOfType<WarDeploymentPanel>();
        if (dp == null || !dp.IsShowing()) return false;
        foreach (var u in dp.availableDeploymentUnits.ToArray())
        {
            if (u == null) continue;
            dp.OnDeploymentUnitSelected(u);
            if (tile.IsSelectedDeploymentUnitDeployableToTile()) return true;
        }
        try { dp.CancelUnitDeployment(); } catch { }
        return false;
    }

    /// <summary>The game's gates on its tile hover besides UI (WarTileRaycaster.HoverRaycast).</summary>
    static string CursorGates()
    {
        try { var gm = GameManager.Instance; return gm == null ? "no GameManager" : $"cursor visible {gm.IsCursorVisible()}, outside the window {gm.IsCursorOutsideWindow()}"; }
        catch (Exception e) { return "cursor gates: " + e.Message; }
    }

    /// <summary>The tile the game hovers now, if any.</summary>
    static string HoveredTile()
    {
        try
        {
            foreach (var t in Managers.Instance?.WarTileManager?.allTiles?.ToArray() ?? Array.Empty<WarTile>())
                if (t != null && t.IsHoveringOverTile()) return t.name;
        }
        catch { }
        return "no tile";
    }

    /// <summary>One unit onto the tile, as the deployment panel does on a click. clicked: the click test's result
    /// (null: none for this one).</summary>
    static bool Deploy(WarTile tile, bool? clicked, string clickNote)
    {
        var dp = UnityEngine.Object.FindObjectOfType<WarDeploymentPanel>();
        if (dp == null || !dp.IsShowing()) { Fail("deploy: the deployment panel is not showing"); return false; }
        var vp = Camera.main != null ? Camera.main.WorldToViewportPoint(tile.transform.position) : Vector3.zero;
        if (clicked == null && !InView(vp)) { Fail($"deploy: {tile.name} is not on screen ({vp.x:0.##}, {vp.y:0.##}); a player could not click it"); return false; }
        foreach (var u in dp.availableDeploymentUnits.ToArray())
        {
            if (u == null) continue;
            dp.OnDeploymentUnitSelected(u);
            if (!tile.IsSelectedDeploymentUnitDeployableToTile()) continue;
            dp.DeployToken(u, tile);
            var tok = tile.GetCurrentToken();
            _deployNo++;
            _result[$"deployed {_deployNo}"] = tok != null ? $"{u.name} on {tile.name}" : "none";
            bool ok = tok != null && clicked != false;
            _say($"  deploy {_deployNo}: {u.name} onto {tile.name} (on screen at {vp.x:0.##}, {vp.y:0.##}{(clicked == null ? "" : "; click test: " + clickNote)}): {(ok ? "PASS" : "FAIL")}");
            if (tok == null) Fail($"deploy {_deployNo}: {u.name} not placed on {tile.name}");
            if (clicked == false) Fail($"deploy: a player could not click {tile.name}: {clickNote}");
            try { dp.CancelUnitDeployment(); } catch { }
            _shot($"camera-{_label}-deployed{_deployNo}");
            return tok != null;
        }
        try { dp.CancelUnitDeployment(); } catch { }
        Fail($"deploy: no available unit can deploy to {tile.name}");
        return false;
    }

    /// <summary>After a deployment: the middle of the view is where it was before it (within the camera's idle sway)
    /// and the scroller follows nothing.</summary>
    static void Stayed(float now)
    {
        var to = Look;
        var d = (to - _beforeDeploy).magnitude;
        var tgt = Scroller?.currentTargetTransform;
        bool ok = d < 0.01f && tgt == null;
        _result[$"view after deployment {_deployNo}"] = FormattableString.Invariant($"{V(_beforeDeploy)} -> {V(to)} ({d:0.####}){(tgt != null ? ", scroller follows " + tgt.name : "")}");
        _say(FormattableString.Invariant($"  view after deployment {_deployNo}: middle of the view {V(_beforeDeploy)} -> {V(to)}, moved {d:0.####}{(tgt != null ? ", the scroller follows " + tgt.name : "")}: {(ok ? "stayed PASS" : "jumped FAIL")}"));
        if (!ok) Fail(FormattableString.Invariant($"deployment {_deployNo}: the view jumped {d:0.###} ({V(_beforeDeploy)} -> {V(to)}){(tgt != null ? ", the scroller follows " + tgt.name : "")}"));
        _shot($"camera-{_label}-after-deploy{_deployNo}");
    }

    /// <summary>The next tile to deploy onto: an empty initial deployment tile in view that an available unit can
    /// take, the nearest to the middle of the view.</summary>
    static WarTile NextDeployTile()
    {
        var dp = UnityEngine.Object.FindObjectOfType<WarDeploymentPanel>();
        if (dp == null || !dp.IsShowing()) return null;
        var tiles = Managers.Instance?.WarTileManager?.allTiles?.ToArray().Where(t => t != null && t.gameObject.activeInHierarchy && t.GetCurrentToken() == null && t.IsInitialDeploymentTile() && InView(Vp(t))).ToList() ?? new();
        WarTile best = null; float bd = float.MaxValue;
        foreach (var u in dp.availableDeploymentUnits.ToArray())
        {
            if (u == null) continue;
            dp.OnDeploymentUnitSelected(u);
            foreach (var t in tiles)
            {
                if (!t.IsSelectedDeploymentUnitDeployableToTile()) continue;
                var v = Vp(t); var dd = Math.Abs(v.x - 0.5f) + Math.Abs(v.y - 0.5f);
                if (dd < bd) { bd = dd; best = t; }
            }
            if (best != null) break;
        }
        try { dp.CancelUnitDeployment(); } catch { }
        return best;
    }

    /// <summary>What can stop camera input, as CameraManager.IsBlockedByUi and MapScroller.LateUpdate read it.</summary>
    public static string Blockers()
    {
        var parts = new List<string>();
        try
        {
            var cam = Cam; var sc = Scroller;
            if (cam == null || sc == null) return "no camera manager";
            var tgt = sc.currentTargetTransform;
            parts.Add($"scroller {(tgt != null ? "follows " + tgt.name + " (locked)" : "free")}");
            parts.Add($"following target {cam.isFollowingTarget}");
            parts.Add($"blocked by UI {cam.IsBlockedByUi()}");
            try { parts.Add($"pointer over UI {cam.IsPointerOverUi}{UnderPointer()}"); } catch (Exception e) { parts.Add("pointer over UI ?" + e.Message); }
            var pn = Panels.Instance;
            if (pn != null)
            {
                parts.Add($"panels block the camera {pn.IsCameraMovementBlocked()}");
                parts.Add($"follow-up transition {pn.IsAnyFollowUpTransitionInProgress()}");
                parts.Add($"centre panel hiding {pn.IsCenterPanelHideAnimationPlaying()}");
                try { parts.Add($"save visual {pn.saveGameVisualPanel?.isShowing}"); } catch { }
            }
            try { parts.Add($"startup completed {Managers.Instance.startupManager?.isStartupCompleted}"); } catch { }
            var fade = UnityEngine.Object.FindObjectOfType<FadePanel>();
            if (fade != null) parts.Add($"fade {fade.IsShowing()}");
            parts.Add($"rendering paused {cam.IsPausedRendering}");
            parts.Add($"movement {sc.currentMovementType}, axis {sc.gamepadKeyboardMovementAxis}");
            parts.Add($"focused {Application.isFocused}, keyboard {Kb()}, view {(Camera.main != null && Camera.main.orthographic ? "orthographic" : "perspective")} {Zoom():0.#####}");
        }
        catch (Exception e) { parts.Add("? " + e.Message); }
        return string.Join(", ", parts);
    }

    static string UnderPointer()
    {
        try
        {
            var es = UnityEngine.EventSystems.EventSystem.current;
            var m = Mouse.current;
            if (es == null || m == null) return "";
            var ped = new UnityEngine.EventSystems.PointerEventData(es) { position = m.position.ReadValue() };
            var hits = new Il2CppSystem.Collections.Generic.List<UnityEngine.EventSystems.RaycastResult>();
            es.RaycastAll(ped, hits);
            var names = new List<string>();
            foreach (var h in hits) { if (h.gameObject != null) names.Add(h.gameObject.name); if (names.Count >= 4) break; }
            return names.Count > 0 ? $" (under the pointer: {string.Join(", ", names)})" : "";
        }
        catch { return ""; }
    }

    static string Kb()
    {
        try { var k = Keyboard.current; return k == null ? "none" : $"{(k.enabled ? "enabled" : "disabled")}"; } catch { return "?"; }
    }

    // ---- input, as the devices would send it -------------------------------------------------------------------

    static float _kx, _ky;
    static bool _button;

    static void ReleaseAll()
    {
        try { Keys(0, 0); } catch { }
        try { if (_button) Button(false); } catch { }
    }

    /// <summary>Puts one key down or up through the input system, as the keyboard does (a playtest's "key"); keys
    /// that share its byte of the keyboard's bit field keep their state.</summary>
    public static bool SetKey(Key key, bool down)
    {
        var k = Keyboard.current;
        if (k == null) return false;
        static uint Bit(InputControl c) => c.stateBlock.byteOffset * 8 + c.stateBlock.bitOffset;
        var target = k[key];
        uint at = Bit(target) / 8;
        byte b = 0;
        foreach (var other in k.allKeys)
            if (other != null && other != target && Bit(other) / 8 == at && other.isPressed) b |= (byte)(1 << (int)(Bit(other) % 8));
        if (down) b |= (byte)(1 << (int)(Bit(target) % 8));
        Delta(k, at - k.stateBlock.byteOffset, new[] { b });
        return true;
    }

    /// <summary>Holds W/A/S/D for a direction (x: right +, y: up +), releasing the others.</summary>
    static void Keys(float x, float y)
    {
        var k = Keyboard.current;
        if (k == null) return;
        if (x == _kx && y == _ky && (x != 0 || y != 0)) return;
        _kx = x; _ky = y;
        // The keys share bytes of the keyboard's bit field, so they go in as one state of those bytes.
        // The game's Move action (SuzerainControls) is bound to W/A/S/D and the gamepad's right stick, not the arrows.
        var keys = new (InputControl c, bool down)[] { (k.dKey, x > 0), (k.aKey, x < 0), (k.wKey, y > 0), (k.sKey, y < 0) };
        // A key's state is one bit of the keyboard's bit field: its byte offset is the field's, its bit offset the
        // key's number (A is bit 15), so the bit is counted from the field's start.
        static uint Bit(InputControl c) => c.stateBlock.byteOffset * 8 + c.stateBlock.bitOffset;
        uint lo = keys.Min(t => Bit(t.c)) / 8, hi = keys.Max(t => Bit(t.c)) / 8 + 1;
        var data = new byte[hi - lo];
        foreach (var (c, down) in keys)
            if (down) data[Bit(c) / 8 - lo] |= (byte)(1 << (int)(Bit(c) % 8));
        Delta(k, lo - k.stateBlock.byteOffset, data);
    }

    internal static void MouseTo(Vector2 p)
    {
        var m = Mouse.current;
        if (m == null) return;
        var data = new byte[8];
        _last2D = p;
        BitConverter.GetBytes(p.x).CopyTo(data, 0); BitConverter.GetBytes(p.y).CopyTo(data, 4);
        Delta(m, m.position.stateBlock.byteOffset - m.stateBlock.byteOffset, data);
    }

    static void Scroll(float y)
    {
        var m = Mouse.current;
        if (m == null) return;
        var data = new byte[8];
        BitConverter.GetBytes(0f).CopyTo(data, 0); BitConverter.GetBytes(y).CopyTo(data, 4);
        Delta(m, m.scroll.stateBlock.byteOffset - m.stateBlock.byteOffset, data);
    }

    /// <summary>The right mouse button: the one the map is dragged with (MapScroller.GetMovementType and
    /// ClickDragMovement read Mouse.rightButton; the left one selects).</summary>
    static void Button(bool down)
    {
        var m = Mouse.current;
        if (m == null) return;
        _button = down;
        var c = m.rightButton.stateBlock;
        uint bit = c.byteOffset * 8 + c.bitOffset;
        // The buttons share a byte: write it whole, the right button's bit set or clear.
        Delta(m, bit / 8 - m.stateBlock.byteOffset, new[] { (byte)(down ? 1 << (int)(bit % 8) : 0) });
    }

    internal static void LeftButton(bool down)
    {
        var m = Mouse.current;
        if (m == null) return;
        var c = m.leftButton.stateBlock;
        uint bit = c.byteOffset * 8 + c.bitOffset;
        Delta(m, bit / 8 - m.stateBlock.byteOffset, new[] { (byte)(down ? 1 << (int)(bit % 8) : 0) });
    }

    static int Code(char a, char b, char c, char d) => (a << 24) | (b << 16) | (c << 8) | d;

    /// <summary>Queues a delta state event ('DLTA') on a device: bytes at an offset in the device's state, as a
    /// device backend sends them. The event is copied into the input system's buffer when queued.</summary>
    static unsafe void Delta(InputDevice dev, uint offset, byte[] data)
    {
        int size = (28 + data.Length + 3) & ~3;
        var p = Marshal.AllocHGlobal(size);
        try
        {
            var b = (byte*)p;
            for (int i = 0; i < size; i++) b[i] = 0;
            *(int*)(b + 0) = Code('D', 'L', 'T', 'A');
            *(ushort*)(b + 4) = (ushort)size;
            *(ushort*)(b + 6) = (ushort)dev.deviceId;
            *(int*)(b + 8) = 0;
            // The header's time is the input system's internal time (the runtime's clock); the input system
            // drops a device's events older than its last one, so it is set through the event's own setter, which
            // adds the offset InputState.currentTime takes away. (Written raw, the events after the first native
            // one on the device were dropped.)
            *(int*)(b + 20) = dev.stateBlock.format.m_Code;
            *(uint*)(b + 24) = offset;
            for (int i = 0; i < data.Length; i++) b[28 + i] = data[i];
            // InputEventPtr is the event's address (its one field); built from it as is.
            var ptr = p;
            var ev = System.Runtime.CompilerServices.Unsafe.As<IntPtr, InputEventPtr>(ref ptr);
            ev.time = InputState.currentTime;
            InputSystem.QueueEvent(ev);
        }
        finally { Marshal.FreeHGlobal(p); }
    }
}
