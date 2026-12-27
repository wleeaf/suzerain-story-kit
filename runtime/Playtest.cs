using System.Text.Json;
using HarmonyLib;
using Il2Cpp;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// Unattended playtest, armed only by StoryMods/.playtest.json (deleted when read, so it runs once):
/// starts a new campaign of the given story pack and plays it - continues dialogue, picks choices, signs bills, takes
/// decisions (a bill: "picks" {"Bill": "sign" | "veto"}; a paged panel: {"Panel": "1,3"}, the options ticked on each page,
/// or {"Panel": "3|1||2,4"}, page by page; an assignment panel, The Neutral Lens's Send Correspondents: {"Panel": 2}, the
/// first 2 entries it can afford, or {"Panel": "Agnolia, Qinal"}, entries by name or title, then Finish),
/// opens the next story fragment - until the target fragment is done or time runs out. Every line and choice
/// goes to StoryMods/playtest/transcript.txt, screenshots to StoryMods/playtest/shots. Normal play never touches it:
/// without a fresh flag file (written in the last hour) nothing here runs and its Harmony patches are not even applied.
/// {"pack": "StoryPack_Rizia", "target": "ModKitTest_Hello", "maxMinutes": 15, "seed": 0, "campaign": "ModKit Playtest"}
/// Optional: "play" (fragments to play like targets, without waiting for them), "fast" (finish every other conversation
/// and narration without playing it), "picks" ({"Decision": "option text regex" or 1-based number}), "prefer" (regexes
/// for conversation responses, tried in order), "scenes3d" (what to click in each 3D scene, see PlaytestScene3D), "watch" and "vars" (what the probes describe, see PlaytestProbe), and
/// "switch": [["my-mod"], ["my-mod"]] (first switches mods on the menu's Mods page, a round at a time, by id),
/// "menuOnly": true (photograph the main menu and stop), "prologue": true (a new campaign plays the story's prologue instead
/// of skipping it; every prologue line is photographed, as at the end of the story), "stopAfter": "regex" (the run stops a
/// few seconds after a line matching it is shown, photographed), "load": 4 (start from the newest save of the campaign "campaign" at the start of that turn, instead of a new campaign:
/// a shorter run when the story to test comes late; only saves of that campaign name are ever loaded), "loadFile":
/// "TurnSave_….json" (start from that save file, any campaign; for tools/run-headless.sh's test prefix, seeded with SEED_SAVES),
/// "actions": [{"at": "turn 2" | "turn 2 step 3" | "after Fragment" | "enabled Fragment" | "endturn 2" | "war 1 2" | "deploy 1", "lua": "...",
/// "enact": "Decree" (enacted at once, as a change would), "sign": "Decree" (the decree panel opened on it and its
/// own button pressed, as the player does: its counsel message and conversation come first when its rule holds), "capture": ["19"], "lose": ["20"] (the enemy takes it), "order": ["12>13"], "fight": ["MyMod_Guard"], "show": "news" | "overview" | "overview:Military/0/Title" | "report:Name" | "decree:Name" | "codex:Name" | "graph:Name" | "journal" | "journal:text" | "reminder:Name" | "collection:Name" | "place:Name" | "bill:Name" | "decrees:Name" | "profile" | "country" | "summary" | "credits:StoryPack" | "menu" | "menu:OnOptionsClick" (the escape menu, and its buttons pressed) | "connections" | "connections:Page" (the posts and who holds them to the transcript) | "tutorial:Name" | "tutorial:Name/2" (its third page),
/// "map": "world" | "main" (the camera on the world map or back on the nation's, as the HUD's button; photograph it
/// with a "shot" in the next action), "talk": "Conversation" (play it again, with "prefer" in place of the run's), "probe": "label", "shot": "label", "key": "F9" (a key pressed and let go through the game's input system, as the keyboard does; a "shot" in the next action shows what it opened),
/// "pan": "front" | "Tile" | true (the camera check: the war map camera moved with real keyboard and mouse input, see
/// PlaytestCamera; at "deploy P", while that phase's deployment panel is up, it ends by deploying a unit onto the tile,
/// unless "deploy": false; "deploys": N units in a row, the first onto the tile, the camera moved by the keys between
/// them, and after each the view must stay where it was; default 3), "recentre": "kit" | "2.0.0" | "0.1.0" (before the
/// check, centre the camera as the runtime does, or as 2.0.0 did, which left it fixed, or as 0.1.0 did, which centred
/// it again after every unit deployed),
/// "save": true, "stop": true, "end": true (the end of the story: epilogue, then the summary, photographed; the run stops
/// there), "loadSave": "TurnSave_….json" (back to the main menu as the escape menu's Main Menu button goes, then that save
/// loaded as "loadFile" does, in the same session; the actions after it run in that game), "checkpoint": "make" | "load"
/// (a checkpoint made as a click on a map place's button makes one; the escape menu's Load Last Checkpoint), "assault":
/// "1,4" (from then on, every war turn spends every action point on taking these city tiles: a greedy player, see
/// PlaytestAssault; "" stops it)}], run in order
/// when the game is quiet (no dialogue or panel waiting); "save" saves the game, loads that save and probes again.
/// A "war P T" action of a phase the General Staff fights without the map (WarSettleBridge) is passed over, with a note,
/// so the actions after it still run.
/// The run stops when every target is done and every action has run.
/// </summary>
public static class Playtest
{
    public static bool Armed;
    /// <summary>Timing runs only: "bare": true applies none of the kit's hooks but the playtest's own and loads no
    /// mod (the game as without the kit, driven and timed the same way); "noMods": true loads no mod, every hook on.</summary>
    public static bool Bare, NoMods;
    /// <summary>A flag file older than this is a leftover (or came out of someone's zip), not a playtest request.</summary>
    static readonly TimeSpan MaxFlagAge = TimeSpan.FromHours(1);
    static readonly System.Text.RegularExpressions.RegexOptions Rx =
        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant;
    static string _pack = "StoryPack_Rizia", _target, _current, _campaign = "ModKit Playtest", _dir;
    /// <summary>"load": the turn of the campaign's save to start from (0: a new campaign).</summary>
    static int _loadTurn;
    /// <summary>"loadFile": the save file to start from, by name (any campaign: meant for the isolated test prefix of
    /// tools/run-headless.sh, which holds only the saves seeded into it).</summary>
    static string _loadFile;
    static int _seed, _choice, _stage, _idle, _shot;
    internal static int Seed => _seed;
    static float _at, _deadline;
    static StreamWriter _tx;
    static MonoBehaviour _handler;
    static List<Choice> _choices;
    static bool _choicesShot;
    static readonly Dictionary<string, int> _opened = new();
    static bool _inTarget;
    static List<string> _targets = new();
    static List<string> _play = new();
    static bool _fast;
    /// <summary>"menuOnly": photograph the main menu and stop.</summary>
    static bool _modPage, _modShot;
    static bool _menuOnly;
    /// <summary>"prologue": the new campaign plays the prologue (photographed line by line) instead of skipping it.</summary>
    static bool _prologue;
    /// <summary>"stopAfter": a line matching it ends the run, a few seconds later (when it is seen).</summary>
    static string _stopAfter;
    static float _stopAfterSeen = -1;
    static Dictionary<string, string> _picks = new();
    static List<string> _prefer = new();
    static List<PtAction> _actions = new();

    sealed class PtAction
    {
        public string At, Lua, Enact, Sign, Probe, Shot, Show, Talk, Focus, Select, Click, Map, Key;
        /// <summary>"loadSave": back to the main menu, then this save loaded (another game in the same session).</summary>
        public string LoadSave;
        /// <summary>"checkpoint": "make" (what a click on a map place's button does before it opens a fragment, as
        /// opening the war operation: PersistenceManager.CreateCheckpoint) or "load" (the escape menu's Load Last
        /// Checkpoint, past its "are you sure": the checkpoint's values put back, the game scene loaded again).</summary>
        public string Checkpoint;
        /// <summary>"assault": "1,4" (target city tiles): from now on, every war turn the player's units take these cities
        /// as greedily as they can (PlaytestAssault); "assault": "" stops it.</summary>
        public string Assault;
        /// <summary>The camera check (PlaytestCamera): "front" or a tile name; at "deploy P" it also deploys a unit
        /// onto that tile.</summary>
        public string Pan;
        /// <summary>Before the camera check: "kit" centres the camera as the runtime does when a phase opens;
        /// "2.0.0" as The Zille War 2.0.0's runtime did (the scroller left following the tile), to show that bug;
        /// "0.1.0" as Story Kit 0.1.0 did, from then on (the camera centred again after every unit deployed).</summary>
        public string Recentre;
        /// <summary>"deploy": false: a camera check at deployment that deploys nothing.</summary>
        public bool NoDeploy;
        /// <summary>"deploys": N: at deployment, N units deployed one after another (the first onto the target), the
        /// camera moved by the keys between them; after each the view must stay where it was (default 3).</summary>
        public int Deploys = 3;
        public List<string> Prefer = new();
        public List<string> Capture = new();
        /// <summary>War: the enemy takes these tiles ("lose").</summary>
        public List<string> Lose = new();
        /// <summary>War orders "A>B": the player's token on tile A does what it can to tile B (move, attack, ...).</summary>
        public List<string> Order = new();
        /// <summary>"place": ["Unit>Tile"] at "deploy P": those units deployed on those tiles first, the rest as usual.</summary>
        public List<string> Place = new();
        /// <summary>War: every player token of these unit types attacks or advances (an adjacent enemy first).</summary>
        public List<string> Fight = new();
        public bool Save, Stop, Done, End;
    }

    static List<string> StrList(JsonElement r, string key)
    {
        var l = new List<string>();
        if (!r.TryGetProperty(key, out var e)) return l;
        if (e.ValueKind == JsonValueKind.String) l.AddRange(e.GetString().Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
        else if (e.ValueKind == JsonValueKind.Array) foreach (var x in e.EnumerateArray()) if (x.ValueKind == JsonValueKind.String) l.Add(x.GetString());
        return l;
    }

    public static void Arm(string modsDir)
    {
        if (modsDir == null) return;
        var flag = Path.Combine(modsDir, ".playtest.json");
        if (!File.Exists(flag)) return;
        try
        {
            var age = DateTime.UtcNow - File.GetLastWriteTimeUtc(flag);
            if (age > MaxFlagAge || age < -MaxFlagAge)
            {
                Plugin.Log.Warning($"Playtest flag {flag} is {age.TotalHours:0.#} hours old; ignored and deleted. Write it just before starting the game.");
                File.Delete(flag);
                return;
            }
            using (var doc = JsonDocument.Parse(File.ReadAllText(flag)))
            {
                var r = doc.RootElement;
                if (r.TryGetProperty("pack", out var p)) _pack = p.GetString();
                // "target": one story fragment, or several separated by commas; the run ends when all are done.
                if (r.TryGetProperty("target", out var t)) _target = t.GetString();
                _targets = (_target ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();
                if (r.TryGetProperty("campaign", out var c)) _campaign = c.GetString();
                if (r.TryGetProperty("seed", out var s)) _seed = s.GetInt32();
                if (r.TryGetProperty("load", out var ld) && ld.ValueKind == JsonValueKind.Number) _loadTurn = ld.GetInt32();
                if (r.TryGetProperty("loadFile", out var lf) && lf.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(lf.GetString())) _loadFile = lf.GetString().Trim();
                _deadline = 60f * (r.TryGetProperty("maxMinutes", out var m) ? m.GetSingle() : 15f);
                _play = StrList(r, "play");
                _fast = r.TryGetProperty("fast", out var fa) && fa.ValueKind == JsonValueKind.True;
                _switch.Clear();
                if (r.TryGetProperty("switch", out var sw) && sw.ValueKind == JsonValueKind.Array)
                    foreach (var round in sw.EnumerateArray()) _switch.Add(round.EnumerateArray().Select(x => x.GetString()).ToArray());
                _menuOnly = r.TryGetProperty("menuOnly", out var mo) && mo.ValueKind == JsonValueKind.True;
                _prologue = r.TryGetProperty("prologue", out var pr) && pr.ValueKind == JsonValueKind.True;
                if (r.TryGetProperty("stopAfter", out var sa) && sa.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(sa.GetString())) _stopAfter = sa.GetString();
                _perf = r.TryGetProperty("perf", out var pf) && pf.ValueKind == JsonValueKind.True;
                WarMapPrep.Disabled = r.TryGetProperty("noPrep", out var np) && np.ValueKind == JsonValueKind.True;
                Bare = r.TryGetProperty("bare", out var br) && br.ValueKind == JsonValueKind.True;
                NoMods = Bare || r.TryGetProperty("noMods", out var nm) && nm.ValueKind == JsonValueKind.True;
                _prefer = StrList(r, "prefer");
                PlaytestScene3D.Read(r);
                PlaytestProbe.Watch = StrList(r, "watch");
                PlaytestProbe.Vars = StrList(r, "vars");
                if (r.TryGetProperty("picks", out var pk) && pk.ValueKind == JsonValueKind.Object)
                    foreach (var x in pk.EnumerateObject()) _picks[x.Name] = x.Value.ValueKind == JsonValueKind.Number ? x.Value.GetInt32().ToString() : x.Value.GetString();
                if (r.TryGetProperty("actions", out var acts) && acts.ValueKind == JsonValueKind.Array)
                    foreach (var a in acts.EnumerateArray())
                    {
                        string S(string k) => a.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
                        bool B(string k) => a.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.True;
                        _actions.Add(new PtAction { At = S("at") ?? "", Lua = S("lua"), Enact = S("enact"), Sign = S("sign"), Probe = S("probe"), Shot = S("shot"), Show = S("show"), Talk = S("talk"), Prefer = StrList(a, "prefer"), Save = B("save"), Stop = B("stop"), Capture = StrList(a, "capture"), Lose = StrList(a, "lose"), Order = StrList(a, "order"), Place = StrList(a, "place"), Fight = StrList(a, "fight"), Focus = S("focus"), Select = S("select"), Click = S("click"), Map = S("map"), LoadSave = S("loadSave"), Checkpoint = S("checkpoint"), Assault = S("assault"), Pan = S("pan") ?? (B("pan") ? "front" : null), Key = S("key"), Recentre = S("recentre"), Deploys = a.TryGetProperty("deploys", out var dn) && dn.ValueKind == JsonValueKind.Number ? dn.GetInt32() : 3, NoDeploy = a.TryGetProperty("deploy", out var dv) && dv.ValueKind == JsonValueKind.False, End = B("end") });
                    }
            }
            File.Delete(flag);
            _dir = Path.Combine(modsDir, "playtest");
            // Clear only what a playtest writes: never a whole folder that might hold someone's files.
            var shots = Path.Combine(_dir, "shots");
            if (Directory.Exists(shots)) foreach (var f in Directory.GetFiles(shots, "*.png")) File.Delete(f);
            Directory.CreateDirectory(shots);
            _tx = new StreamWriter(Path.Combine(_dir, "transcript.txt")) { AutoFlush = true };
            if (_perf) Perf.Start(_dir);
            if (_perf) Perf.Trace = () =>
            {
                var cam = Camera.main; var sc = Managers.Instance?.cameraManager?.mapScroller;
                var m = UnityEngine.InputSystem.Mouse.current?.position.ReadValue();
                return FormattableString.Invariant($"cam {cam?.transform.position.x:0.###} {cam?.transform.position.z:0.###} scroller {sc?.transform.position.x:0.###} {sc?.transform.position.z:0.###} target {sc?.currentTargetTransform?.name ?? "none"} mouse {m?.x:0} {m?.y:0}");
            };
            Armed = true;
            Say(FormattableString.Invariant($"Playtest armed: pack {_pack}, target {_target ?? "(none)"}, seed {_seed}, {_deadline / 60:0} min"));
        }
        catch (Exception e) { Plugin.Log.Error("Playtest config unreadable: " + e.Message); }
    }

    /// <summary>The story is ending (an "end" action ran): every epilogue line is photographed, and the run stops at the summary.</summary>
    static bool _ending;

    /// <summary>A cue (music, sound, camera) the game played, for the transcript.</summary>
    public static void Cue(string s) { if (Armed) Say("    ♪ " + s); }
    /// <summary>After a cue that names a mod's track or sound: what the game's audio sources are playing now.</summary>
    public static void CueState(string name) { if (Armed && name != null && name.Contains(ImageKit.Prefix)) Say("    ♪ now: " + AudioState()); }

    internal static void Say(string s)
    {
        Plugin.Log.Msg("[Playtest] " + s);
        try { _tx?.WriteLine(s); } catch { }
    }

    static bool _perf;

    static void Stop(string why)
    {
        Armed = false;
        Perf.Stop();
        // A screenshot is written at the end of the frame, and a second one in the same frame replaces it: an action's
        // own "shot" with its "stop" is kept as the last picture.
        if (_shotFrame != Time.frameCount) Shot("end");
        Say("Playtest finished: " + why);
        try { _tx?.Dispose(); } catch { }
        _tx = null;
    }

    static int _shotFrame = -1;

    public static void Shot(string name)
    {
        if (_dir == null) return;
        _shotFrame = Time.frameCount;
        try
        {
            ScreenCapture.CaptureScreenshot(Path.Combine(_dir, "shots", $"{++_shot:D3}_{name}.png"), 1);
            PlaytestText.Look(_dir, $"{_shot:D3}_{name}");
            // Where the camera is, for shots of the maps.
            var cam = Camera.main;
            if (cam != null && (PlaytestWar.OnWarMap() || name.Contains("place") || name.Contains("valley")))
            {
                string extra = "";
                try
                {
                    var sc = Managers.Instance.cameraManager.mapScroller;
                    var tgt = sc?.currentTargetTransform;
                    extra = $"; scroller target {(tgt != null ? $"{tgt.name} at ({tgt.position.x:0.###}, {tgt.position.z:0.###})" : "none")}, bounds {sc?.bounds.center}/{sc?.bounds.size}";
                }
                catch (Exception e) { extra = "; scroller: " + e.Message; }
                Say($"  shot {_shot:D3}_{name}: camera at ({cam.transform.position.x:0.###}, {cam.transform.position.y:0.###}, {cam.transform.position.z:0.###}) looking {cam.transform.forward.x:0.##}, {cam.transform.forward.y:0.##}, {cam.transform.forward.z:0.##}{extra}");
            }
        }
        catch (Exception e) { Plugin.Log.Warning("[Playtest] screenshot failed: " + e.Message); }
    }

    // Called by the handler patches.
    public static void OnLine(MonoBehaviour handler, DialogueLine line)
    {
        if (!Armed || line == null) return;
        try { Line(handler, line); }
        catch (Exception e) { Plugin.Log.Warning("[Playtest] line: " + e.Message); }
    }

    static void Line(MonoBehaviour handler, DialogueLine line)
    {
        _handler = handler;
        _lastLineAt = Time.realtimeSinceStartup;
        if (_chosen != null) { _choices = null; _chosen = null; _retries = 0; }
        var speaker = line.IsPlayerLine ? null : ConversationHandler.ResolveSpeaker(line.Speaker);
        var who = line.IsPlayerLine ? "YOU" : speaker?.CharacterProperties?.CharacterName ?? line.Speaker;
        Say($"  {who}: {line.Text}");
        // In a target, the speaker's title as the game has it now (UpdateCharacterTitle changes it; on screen it shows
        // only in the portrait's tooltip, which a playtest can't hover).
        if (_inTarget && speaker?.CharacterProperties != null && !string.IsNullOrEmpty(speaker.CharacterProperties.CharacterTitle))
            Say($"    (title: {speaker.CharacterProperties.CharacterTitle})");
        if (_stopAfter != null && _stopAfterSeen < 0 && System.Text.RegularExpressions.Regex.IsMatch(line.Text ?? "", _stopAfter, Rx))
        { _stopAfterSeen = Time.realtimeSinceStartup; Say($"  (the line \"{_stopAfter}\" was shown: the run stops in a few seconds)"); }
        if (_inTarget && _audioSaidFor != _current) { _audioSaidFor = _current; Say("    ♪ playing: " + AudioState()); }
        if (_inTarget) Shot("line");
    }

    static string _audioSaidFor;
    /// <summary>The music the game is playing (its music sources and the map's), for the transcript of a target's first
    /// line: what a conversation's music setting did.</summary>
    static string AudioState()
    {
        try
        {
            var am = UnityEngine.Object.FindObjectOfType<AudioManager>();
            if (am == null) return "no audio manager";
            static string Of(TemplateAudioSource t)
            {
                var a = t != null ? t.GetAudioSource() : null;
                return a == null ? null : $"{(a.clip != null ? a.clip.name : "?")}{(a.clip != null && a.clip.name.StartsWith(ImageKit.Prefix, StringComparison.Ordinal) ? $" {a.clip.length:0.0}s" : "")}{(a.isPlaying ? "" : " (stopped)")}";
            }
            var music = new List<string>();
            if (am.currentMusicSources != null) foreach (var t in am.currentMusicSources) { var x = Of(t); if (x != null) music.Add(x); }
            var map = Of(am.currentMapMusicAudioSource);
            var sfx = am.dialogueSfxAudioSource;
            return $"music [{string.Join(", ", music)}]; map music {map ?? "none"}; sound source {(sfx == null ? "none" : sfx.isPlaying ? "playing" : "quiet")}";
        }
        catch (Exception e) { return "unknown (" + e.Message + ")"; }
    }

    public static void OnChoices(MonoBehaviour handler, Il2CppSystem.Collections.Generic.List<Choice> choices)
    {
        if (!Armed || choices == null) return;
        try { Choices(handler, choices); }
        catch (Exception e) { Plugin.Log.Warning("[Playtest] choices: " + e.Message); }
    }

    static void Choices(MonoBehaviour handler, Il2CppSystem.Collections.Generic.List<Choice> choices)
    {
        _handler = handler;
        _lastLineAt = Time.realtimeSinceStartup;
        _chosen = null; _retries = 0;
        _choices = new List<Choice>();
        foreach (var c in choices) if (c != null) _choices.Add(c);
        for (int i = 0; i < _choices.Count; i++) Say($"    [{i + 1}] {_choices[i].MenuText}");
        _choicesShot = false;
    }

    static UnityEngine.InputSystem.Key? _keyUp;
    static float _keyUpAt;

    public static void Update()
    {
        if (!Armed) return;
        float now = Time.realtimeSinceStartup;
        try
        {
            if (now > _deadline + _startTime && _stage >= 10) { Stop("time limit"); return; }
            if (_stopAfterSeen >= 0 && now - _stopAfterSeen > 7) { Shot("stop_after"); Stop($"the line \"{_stopAfter}\" was shown"); return; }
            if (_close != null && Time.frameCount > _shotFrame) { var c = _close; _close = null; try { c(); } catch (Exception e) { Say($"closing {_shownName}: {e.Message}"); } }
            if (_keyUp != null && now >= _keyUpAt) { PlaytestCamera.SetKey(_keyUp.Value, false); _keyUp = null; }
            if (now < _at) return;
            Step(now);
        }
        catch (Exception e)
        {
            _at = now + 2;
            if (++_failures > 200) { Armed = false; Plugin.Log.Error("[Playtest] stopped after repeated failures: " + e.Message); return; }
            Say("step failed: " + e.Message);
        }
    }

    static float _startTime;
    static int _failures;

    static T Find<T>() where T : UnityEngine.Object =>
        Resources.FindObjectsOfTypeAll<T>().FirstOrDefault(o => (o as Component)?.gameObject.scene.IsValid() ?? true);

    static void Step(float now)
    {
        if (_stage >= 2) NoteDone();
        switch (_stage)
        {
            case 0:   // main menu up and settled
            {
                // A game's first start (a fresh prefix, as tools/run-headless.sh's test prefix is at first) asks for
                // analytics consent before the main menu: declined, as the default that sends nothing.
                var consent = UnityEngine.Object.FindObjectOfType<ConsentPanel>();
                if (consent != null && consent.IsShowing()) { Say("First start: the analytics consent panel; declined"); consent.OnDeclineClick(); _at = now + 3; return; }
                var menu = UnityEngine.Object.FindObjectOfType<MainMenuPanel>();
                if (menu == null || !menu.IsShowing())
                {
                    if (now - _menuWaitSaid > 60) { _menuWaitSaid = now; Say("Waiting for the main menu: " + ShowingPanels()); }
                    _at = now + 2; return;
                }
                _stage = 1; _at = now + 10; return;
            }
            case 1:
            {
                var menu = UnityEngine.Object.FindObjectOfType<MainMenuPanel>();
                if (menu == null) { if (_switchStep == 4) { _at = now + .25f; return; } _stage = 0; _at = now + 2; return; }
                // The screenshot is written at the end of the frame: whatever starts the game in this frame would hide
                // the menu (and the kit's line on it) first, so the next step goes on.
                if (!_menuShot) { _menuShot = true; Shot("menu"); _at = now + 1; return; }
                if (_menuOnly && !_modPage) { _modPage = true; bool on = ModOptions.Press(); Say("the menu's Mod Options: " + on); if (on) { _at = now + 1.5f; return; } }
                if (_menuOnly && !_modShot) { _modShot = true; Shot("mod-options"); _at = now + 1; return; }
                if (_switch.Count > 0) { SwitchRound(now, menu); return; }
                if (_menuOnly) { Stop("the main menu (\"menuOnly\")"); return; }
                if (_loadTurn > 0 || _loadFile != null) { LoadStart(now); return; }
                menu.OnNewGameClick();
                _stage = 2; _at = now + 4; return;
            }
            case 5:   // a save is loading ("load")
            {
                var gm = Find<GameManager>();
                bool ready = gm != null && !gm.IsInMainMenu() && UnityEngine.Object.FindObjectOfType<GameFlowManager>() != null && GameFlow.CurrentTurnNo == _loadTurn;
                if (!ready) { if (now - _saveAt > 180) Stop($"the save did not load: {State()}"); else _at = now + 2; return; }
                Say($"Loaded: turn {GameFlow.CurrentTurnNo}");
                Shot("loaded");
                _stage = 10; _startTime = now; _at = now + 8; return;
            }
            case 2:
            {
                var sel = UnityEngine.Object.FindObjectOfType<StorySelectionPanel>();
                StoryPackDetails details = null;
                foreach (var d in EntityDataManager.StoryPackDetails)
                    if (StoryPackManager.GetDefinitionOfDetails(d.NameInDatabase)?.NameInDatabase == _pack) details = d;
                if (sel == null || details == null) { Stop($"story selection {(sel == null ? "did not open" : "has no " + _pack)}"); return; }
                sel.SelectStoryPack(details);
                sel.OnSkipPrologueValueChanged(!_prologue);
                if (_prologue) Say("The prologue is played (\"prologue\")");
                _stage = 3; _at = now + 3; return;
            }
            case 3:
            {
                var sel = UnityEngine.Object.FindObjectOfType<StorySelectionPanel>();
                if (sel == null) { Stop("story selection closed before starting"); return; }
                Shot("selection");
                sel.OnButtonClick();
                _stage = 4; _at = now + 4; return;
            }
            case 4:
            {
                var ncp = UnityEngine.Object.FindObjectOfType<NewGameConfirmationPanel>();
                Shot("after_start");
                if (ncp == null || !ncp.IsShowing()) { Say("no campaign name panel; going on: " + State()); }
                else { if (ncp.inputField != null) ncp.inputField.text = _campaign; ncp.OnDoneButtonClick(); Say($"New campaign '{_campaign}'"); }
                _stage = 10; _startTime = now; _at = now + 15; return;
            }
            default:
                Play(now);
                return;
        }
    }

    /// <summary>"load": the newest save of the playtest campaign, of this story, made at the start of the turn asked for
    /// (a turn save); never a save of another campaign.</summary>
    static float _menuWaitSaid;
    static bool _menuShot;

    /// <summary>The UI panels showing now (the main menu wait says what is in its way).</summary>
    static string ShowingPanels()
    {
        var names = new List<string>();
        try
        {
            foreach (var mb in UnityEngine.Object.FindObjectsOfType<MonoBehaviour>())
            {
                var panel = mb?.TryCast<IUIPanel>();
                if (panel == null) continue;
                bool showing = false;
                try { showing = panel.IsShowing(); } catch { }
                if (showing) names.Add(mb.GetIl2CppType().Name);
            }
        }
        catch (Exception e) { return "? " + e.Message; }
        return names.Count == 0 ? "no panel showing" : string.Join(", ", names.Distinct());
    }

    /// <summary>"switch": rounds of mods switched on the Mods page, one round after the other, then the run goes on (with
    /// "menuOnly" it stops). Each: the page opened, the switches clicked, the page left, the menu waited for and photographed.</summary>
    static readonly List<string[]> _switch = new();
    static int _switchStep, _switchRound;
    static void SwitchRound(float now, MainMenuPanel menu)
    {
        switch (_switchStep)
        {
            case 0: Say($"Mods page, round {++_switchRound}: {ModOptions.Press()}; now {string.Join(", ", ModSwitch.All.Select(i => $"{i.Key} {(i.Now ? "on" : "off")}"))}"); _switchStep = 1; _at = now + 1.5f; return;
            case 1: foreach (var id in _switch[0]) Say($"  {id} clicked: {ModOptions.Switch(id)}"); _switchStep = 2; _at = now + 1; return;
            case 2: Shot("mods-" + _switchRound); _switchStep = 3; _at = now + 1; return;
            case 3: menu.OnHeaderBackClick(); Say($"  left; {Memory.WorkingSetMB()} MB"); _switchStep = 4; _saveAt = now; _at = now + 1; return;
            case 4:
                if (ModSwitch.Clock != null || !menu.IsShowing()) { if (now - _saveAt > 90) Stop("the menu didn't come back after the mods were switched"); else _at = now + .25f; return; }
                Say($"  the menu is back after {now - _saveAt:0.0} s; {Memory.WorkingSetMB()} MB; the kit's line: {MenuMarkerText.Make(Plugin.Version, LoadReport.Last).Replace("\n", " / ")}"); _switchStep = 5; _at = now + 4; return;
            default: Shot("menu-" + _switchRound); _switch.RemoveAt(0); _switchStep = 0; _at = now + 1; return;
        }
    }

    static void LoadStart(float now)
    {
        var pm = Find<PersistenceManager>();
        SaveFile file;
        if (_loadFile != null)
        {
            string Bare(string n) => n != null && n.EndsWith(".json", StringComparison.OrdinalIgnoreCase) ? n[..^5] : n;
            file = pm?.AllSaveFiles.ToArray().FirstOrDefault(f => f?.saveData != null && string.Equals(Bare(f.fileName), Bare(_loadFile), StringComparison.OrdinalIgnoreCase));
            if (file == null) { Stop($"no save file {_loadFile}"); return; }
            _loadTurn = file.saveData.turnNo;
            _pack = file.saveData.currentStoryPack ?? _pack;
        }
        else file = pm?.AllSaveFiles.ToArray()
            .Where(f => f?.saveData != null && f.saveData.campaignName == _campaign && f.saveData.currentStoryPack == _pack && f.saveData.turnNo == _loadTurn
                        && f.saveData.saveFileType == PersistenceManager.SaveFileType.TurnSave)
            .OrderByDescending(f => f.LastModified).FirstOrDefault();
        if (file == null) { Stop($"no turn save of the campaign '{_campaign}' at turn {_loadTurn} of {_pack}"); return; }
        var gm = Find<GameManager>();
        if (gm == null) { Stop("no game manager to load the save with"); return; }
        Say($"Loading {file.fileName} (campaign {file.saveData.campaignName}, turn {file.saveData.turnNo})");
        // As the game's own Load page does: close the menu, load the save's scene, then the save itself.
        UnityEngine.Object.FindObjectOfType<MainMenuPanel>()?.Hide();
        pm.ClearCheckpoint();
        gm.LoadScene(file.saveData.sceneBuildIndex, (UnityEngine.Events.UnityAction)(() => { pm.ResetProloguePlayerPrefs(); pm.LoadSaveFile(file); }));
        _stage = 5; _saveAt = now; _at = now + 15;
    }

    static void Play(float now)
    {
        _at = now + 1.2f;
        if (_saveStage != 0) { SaveReload(now); return; }
        if (_checkpointAt >= 0) { CheckpointBack(now); return; }
        if (_sign.panel != null) { SignPress(); _at = now + 3; _idle = 0; return; }
        if (_shown != null)
        {
            if (_then != null) { var t = _then; _then = null; try { t(); } catch (Exception e) { Say($"  show {_shownName}: {e.Message}"); } return; }
            if (now < _shownAt) { try { _scroll?.Invoke(); } catch { } return; }
            Shot("show_" + _shownName);
            _scroll = null;
            // Closed on a later frame: the screenshot is written at the end of this one, and a page that closes at
            // once (the Collections page going back to the menu) would be gone from it.
            _close = _shown;
            _shown = null; _at = now + 2; return;
        }
        // The game marks a fragment done before its last lines play, so also wait for the dialogue to close.
        // After "end", the run waits for the summary (which stops it).
        if (!_ending && GameFlow.DoneStoryFragmentsNames != null && _targets.All(Finished) && _actions.All(a => a.Done)
            && (_targets.Count > 0 || _actions.Count > 0) && !VeinsRuntimeManager.IsDialogueActive && _choices == null)
        { Stop(_targets.Count > 0 ? $"target {string.Join(", ", _targets)} done" : "every action ran"); return; }

        // 0. Confirmation dialogs ("Are you sure?", notices). Never buys, signs in or rates anything.
        var conf = Find<ConfirmationPanel>();
        if (conf != null && conf.IsShowing() && !conf.IsClosing())
        {
            var buttons = new[] { conf.button_1, conf.button_2, conf.button_3 };
            var labels = new[] { conf.buttonText_1, conf.buttonText_2, conf.buttonText_3 };
            var live = Enumerable.Range(0, 3).Where(i => buttons[i] != null && buttons[i].gameObject.activeInHierarchy && buttons[i].interactable).ToList();
            string L(int i) => labels[i]?.text ?? "";
            bool Risky(int i) => System.Text.RegularExpressions.Regex.IsMatch(L(i), "buy|purchase|store|shop|sign in|log ?in|account|rate|review|ticket|watch|ad\\b", Rx);
            bool Yes(int i) => System.Text.RegularExpressions.Regex.IsMatch(L(i), "^(yes|ok|okay|continue|confirm|start|done|proceed|accept)", Rx);
            int pick = live.Where(i => Yes(i) && !Risky(i)).DefaultIfEmpty(-1).First();
            if (pick < 0) pick = live.Where(i => !Risky(i)).DefaultIfEmpty(-1).Last();
            Say($"Confirmation \"{conf.mainText?.text}\" [{string.Join(" | ", live.Select(L))}] -> {(pick >= 0 ? L(pick) : "close")}");
            if (pick >= 0) buttons[pick].onClick.Invoke(); else conf.closeButton?.onClick.Invoke();
            _at = now + 3; _idle = 0; return;
        }

        // Setup panels the story opens in the middle of a conversation.
        var cust = Find<CharacterCustomizationPanel>();
        if (cust != null && cust.IsShowing() && !cust.IsFollowUpTransitionInProgress())
        {
            Shot("customization");
            Say("Character customization: randomize, finish");
            cust.OnRandomize(); cust.OnFinish();
            _at = now + 4; _idle = 0; return;
        }
        var paged = Find<PagedDecisionPanel>();
        if (paged != null && paged.IsShowing() && !paged.IsFollowUpTransitionInProgress())
        {
            // Each page: the options "picks" names for the panel ("1,3") are ticked, then it is photographed; then
            // the next page, and on the last one Finish.
            string pname = "?"; int idx = 0, count = 1;
            try { pname = paged.currentPagedDecisionPanelData?.NameInDatabase ?? "?"; idx = paged.currentPageIndex; count = paged.numberOfPages; } catch { }
            var key = $"{pname}#{idx}";
            if (_pagedTicked.Add(key))
            {
                if (_picks.TryGetValue(pname, out var want)) Say($"Paged decision {pname}, page {idx + 1} of {count}: " + TickOptions(paged, want));
                _at = now + 1.5f; _idle = 0; return;
            }
            if (_pagedShot.Add(key)) { Shot("paged_decision"); Say($"Paged decision {pname}: page {idx + 1} of {count}{PanelValues(paged)}"); _at = now + 1; _idle = 0; return; }
            // A page taller than the panel (a carousel picture and its options) is scrolled to its end and photographed again.
            if (_pagedScrolled.Add(key) && ScrollPageToEnd(paged)) { _at = now + 1; _idle = 0; return; }
            if (_scrolledNow && _pagedScrollShot.Add(key)) { _scrolledNow = false; Shot("paged_decision_end"); _at = now + 1; _idle = 0; return; }
            if (idx < count - 1 && _pagedTurns++ < 30) paged.IncrementPageIndex(1);
            else if (paged.IsFinishButtonInteractable()) { Say($"Paged decision {pname}: finish{PanelValues(paged)}"); paged.OnFinish(); _pagedTurns = 0; _pagedTicked.RemoveWhere(k => k.StartsWith(pname + "#")); _pagedShot.RemoveWhere(k => k.StartsWith(pname + "#")); _pagedScrolled.RemoveWhere(k => k.StartsWith(pname + "#")); _pagedScrollShot.RemoveWhere(k => k.StartsWith(pname + "#")); }
            else if (_pagedTurns++ < 30) paged.IncrementPageIndex(1);
            else { Say("Paged decision: finish stays disabled"); _pagedTurns = 0; }
            _at = now + 2; _idle = 0; return;
        }
        // An assignment panel (The Neutral Lens's Send Correspondents): entries picked, photographed, then Finish
        // (its "Are you sure?" is answered above).
        var assign = Find<AssignmentPanel>();
        if (assign == null || !assign.IsShowing()) _assignStage = 0;
        else if (!assign.isFinishConfirmationShowing) { Assign(assign, now); return; }
        // The end of the story: the summary (after the epilogue).
        var sum = Find<SummaryPanel>();
        if (sum != null && sum.IsShowing())
        {
            if (_summaryStage == 0)
            {
                _summaryStage = 1; Shot("summary_character");
                try { Say($"Summary: {sum.GetSummaryTitleText()} | {sum.GetSummaryText()?.Replace("\n", " / ")}"); } catch (Exception e) { Say("Summary text: " + e.Message); }
                try { sum.ShowSummaryPanelPage(SummaryPanel.SummaryPanelPage.Summary); } catch (Exception e) { Say("Summary page: " + e.Message); }
                _at = now + 3; _idle = 0; return;
            }
            if (_summaryStage == 1) { _summaryStage = 2; Shot("summary"); _at = now + 1; _idle = 0; return; }
            Stop("the summary is shown"); return;
        }

        // 1. Dialogue: answer a choice, or continue.
        if (_choices != null && _choices.Count > 0 && _handler != null)
        {
            // The game ignores a response while another panel is still closing, so keep clicking until the story moves.
            if (_chosen == null)
            {
                // The epilogue loads its scene and types its text in while the first choices are already offered, so
                // at the end of the story each choice waits until its text is on screen, and is photographed first.
                bool slides = _ending || _prologue && _handler.TryCast<PrologueEpilogueConversationHandler>() != null;
                if (slides && now - _lastLineAt < 5) { _at = now + 0.5f; return; }
                if (slides) Shot(_ending ? "epilogue" : "prologue");
                int n = -1;
                foreach (var pref in _prefer)
                {
                    n = _choices.FindIndex(c => System.Text.RegularExpressions.Regex.IsMatch(c.MenuText ?? "", pref, Rx));
                    if (n >= 0) break;
                }
                if (n < 0) n = (_seed + _choice++) % _choices.Count;
                _chosen = _choices[n];
                Say($"  -> chose [{n + 1}] {_chosen.MenuText}");
            }
            else if (now - _chosenAt < 2) return;
            else if (++_retries > 20) { Say("  (the game does not take the response)"); _choices = null; _chosen = null; return; }
            _chosenAt = now;
            // The menu becomes clickable only once the handler shows its pending responses, which can need a continue.
            var ch = _handler.TryCast<ConversationHandler>();
            bool shown = ch == null || ch.responsesAreShown;
            if (_retries > 1) Say($"    (attempt {_retries}: responses shown {shown})");
            // The menu is photographed once its options are on screen (when offered, the last line is still showing),
            // and answered on the next try, so the shot is taken before the answer closes it.
            if (shown && _inTarget && !_choicesShot) { _choicesShot = true; Shot("choices"); _idle = 0; return; }
            if (shown) Respond(_handler, _chosen); else Continue(_handler);
            _idle = 0; return;
        }
        // A decision or bill shown over a conversation (or after one that never closed) is answered first.
        bool panelUp = Find<DecisionPanel>()?.IsShowing() == true || Find<BillPanel>()?.IsShowing() == true;
        if (VeinsRuntimeManager.IsDialogueActive && _handler != null && !panelUp)
        {
            // A tutorial the game opens over a conversation (turn 1's war production one, at the turn's end) holds it.
            var tutorial = Find<TutorialPanel>();
            if (tutorial != null && tutorial.IsShowing() && now - _lastLineAt > 3) { Say("  closing a tutorial panel over the conversation"); tutorial.OnCloseButtonClick(); _at = now + 1; return; }
            // OnContinue restarts the game's continue coroutine, so calling it every frame would never let it finish.
            if (now - _lastLineAt > 20 && now - _stallShotAt > 20)
            {
                _stallShotAt = now;
                Shot("stall");
                Say($"No new line for {now - _lastLineAt:0} s: {State()}");
            }
            Continue(_handler); _at = now + 0.8f; _idle = 0; return;
        }
        if (_inTarget)
        {
            // The game finishes a conversation (marks it done) once its panel has closed, a moment after the last line.
            if (_endSeenAt < 0) { _endSeenAt = now; _at = now + 3; return; }
            _endSeenAt = -1;
            _inTarget = false; _ended.Add(_current);
            bool done = GameFlow.DoneStoryFragmentsNames?.Contains(_current) == true, open = GameFlow.EnabledNotDoneStoryFragmentsNames?.Contains(_current) == true;
            Say($"== end of {_current}{(done ? "" : $" (not in the game's done list; {(open ? "still enabled" : "no longer enabled")})")}");
        }

        // 2. Panels that wait for the player.
        var bill = Find<BillPanel>();
        if (bill != null && bill.IsShowing())
        {
            string bname = "?"; try { bname = bill.currentBillData?.NameInDatabase ?? "?"; } catch { }
            bool sign = _picks.TryGetValue(bname, out var bw) ? !bw.StartsWith("veto", StringComparison.OrdinalIgnoreCase) : (_seed + _choice++) % 3 != 2;
            if (_targets.Contains(bname) || _play.Contains(bname) || _picks.ContainsKey(bname))
            {
                if (_billShot != bname) { _billShot = bname; Shot("bill"); _at = now + 1; _idle = 0; return; }
                Say($"Bill {bname}");
            }
            Say($"Bill: {(sign ? "sign" : "veto")}");
            if (sign) bill.SignBill(); else bill.VetoBill();
            _at = now + 8; _idle = 0; return;
        }
        var dec = Find<DecisionPanel>();
        if (dec != null && dec.IsShowing())
        {
            // In the order the panel shows them (FindObjectsOfType has no order, so "picks" numbers would miss).
            var opts = UnityEngine.Object.FindObjectsOfType<TemplateDecisionOptionButton>().Where(b => b.gameObject.activeInHierarchy)
                .OrderBy(b => b.transform.GetSiblingIndex()).ToArray();
            if (opts.Length > 0)
            {
                var dname = dec.currentDecisionData?.NameInDatabase ?? "?";
                // As the button shows it: a text with {memory items} is filled when the panel opens.
                string Text(TemplateDecisionOptionButton b)
                {
                    string raw; try { raw = b.currentDecisionOption?.Text ?? "?"; } catch { return "?"; }
                    if (!raw.Contains('{')) return raw;
                    try { foreach (var t in b.GetComponentsInChildren<Il2CppTMPro.TMP_Text>()) if ((t.text ?? "").Trim().Length > 1) return t.text.Trim(); } catch { }
                    return raw;
                }
                if (_decisionShot != dname && (_targets.Contains(dname) || _play.Contains(dname) || _picks.ContainsKey(dname) || PlaytestProbe.Watch.Any(w => dname.StartsWith(w, StringComparison.Ordinal))))
                { _decisionShot = dname; Shot("decision"); _at = now + 1; _idle = 0; return; }
                if (dname != _current && dname != _lastDecision) Say($"Decision {dname} opened by the game (the driver opened {_current})");
                _lastDecision = dname;
                int n = -1;
                if (_picks.TryGetValue(dname, out var want))
                    n = int.TryParse(want, out var k) ? Math.Clamp(k - 1, 0, opts.Length - 1)
                        : Array.FindIndex(opts, b => System.Text.RegularExpressions.Regex.IsMatch(Text(b), want, Rx));
                if (n < 0) n = (_seed + _choice++) % opts.Length;
                Say($"Decision {dname}: [{string.Join(" | ", opts.Select(Text))}] -> option {n + 1} {Text(opts[n])}");
                opts[n].OnClick();
                _at = now + 6; _idle = 0; return;
            }
        }
        // Reports the game opens by itself (the result of a war operation, say): read, then close.
        var rep = Find<ReportPanel>();
        if (rep != null && rep.IsShowing())
        {
            Shot("report");
            Say("Report shown; close");
            rep.OnCloseButtonClick();
            _at = now + 3; _idle = 0; return;
        }

        // Setup screens before the story: the parallel-story archetype choice.
        var arch = Find<ArchetypeSelectionPanel>();
        if (arch != null && arch.IsShowing())
        {
            var slots = arch.GetInstantiatedArchetypeSlots();
            var real = new List<TemplateArchetypeSlot>();
            if (slots != null) foreach (var sl in slots) if (sl != null && sl.ArchetypeData != null && sl.gameObject.activeInHierarchy) real.Add(sl);
            if (real.Count > 0)
            {
                var sl = real[(_seed + _choice++) % real.Count];
                Say($"Archetype: {sl.title?.text}");
                sl.OnSelectArchetypeButtonClick();   // asks "Are you sure?"; the confirmation handler answers
            }
            _at = now + 4; _idle = 0; return;
        }

        // The prologue-skip screen: keep its default picks and confirm.
        var skip = Find<SkipProloguePanel>();
        if (skip != null && skip.IsShowing())
        {
            Shot("skip_prologue");
            Say("Skip prologue: confirm the default choices");
            skip.OnConfirmClick();
            _at = now + 5; _idle = 0; return;
        }

        // The war map: deployment, the end of a phase; actions on the player's turn, then end the turn.
        bool onWar = PlaytestWar.OnWarMap();
        if (onWar)
        {
            if (PlaytestCamera.Running) { if (PlaytestCamera.Tick()) { _at = now; return; } _at = now + 1; _idle = 0; return; }
            // "deploy P" actions run while the deployment panel is up, before the army is deployed.
            if (PlaytestWar.Deploying() && _actions.FirstOrDefault(x => !x.Done)?.At.StartsWith("deploy ", StringComparison.Ordinal) == true && RunActions(now)) return;
            if (PlaytestWar.Step(Say, l => Probe(l), Shot, out var wait)) { _at = now + wait; _idle = 0; _warWaitSince = now; return; }
            if (!PlaytestWar.PlayerTurn())
            {
                // The enemy's moves take a while; a minute with no player turn means something waits for input.
                if (now - _warWaitSince > 60 && now - _warWaitSaid > 60)
                {
                    _warWaitSaid = now; Shot("war_wait");
                    Say($"War: no player turn for {now - _warWaitSince:0} s: {PlaytestWar.Why()}");
                }
                _at = now + 1.5f; return;
            }
            _warWaitSince = now;
            if (RunActions(now)) return;
            if (PlaytestAssault.Step(Say, out var aw)) { _at = now + aw; _idle = 0; return; }
            if (PlaytestWar.EndTurn(Say)) { _at = now + 5; _idle = 0; return; }
            _at = now + 1.5f; return;
        }
        _warWaitSince = now;

        // Actions due now (the game is quiet: no dialogue, panel or war turn waiting).
        if (RunActions(now)) return;

        // 3. Open the next story fragment (the target first).
        var gfm = UnityEngine.Object.FindObjectOfType<GameFlowManager>();
        var frs = gfm?.GetEnabledNotDoneStoryFragments();
        if (frs != null && frs.Count > 0)
        {
            var names = new List<(string name, StoryFragmentData f)>();
            foreach (var f in frs) names.Add((NameOf(f), f));
            var pick = names.FirstOrDefault(x => _targets.Contains(x.name));
            if (pick.f == null) pick = names.FirstOrDefault(x => _play.Contains(x.name));
            if (pick.f == null) pick = names.OrderBy(x => _opened.GetValueOrDefault(x.name)).First();
            if (_opened.GetValueOrDefault(pick.name) >= 3) { Idle(gfm, $"{pick.name} would not open"); return; }
            _opened[pick.name] = _opened.GetValueOrDefault(pick.name) + 1;
            bool chosen = _targets.Contains(pick.name) || _play.Contains(pick.name);
            bool talk = pick.f.TryCast<ConversationData>() != null || pick.f.TryCast<NarrationData>() != null;
            if (_fast && !chosen && talk)
            {
                Say($"== skip {pick.name} (turn {GameFlow.CurrentTurnNo}, step {GameFlow.CurrentStepNo})");
                // Only marked done: StoryFragments.Begin would start its dialogue (and its setup panels) in the background.
                gfm.FinishStoryFragment(pick.f, null);
                _at = now + 2; _idle = 0; return;
            }
            Say($"== open {pick.name} (turn {GameFlow.CurrentTurnNo}, step {GameFlow.CurrentStepNo}; enabled: {string.Join(", ", names.Select(x => x.name))})");
            _inTarget = chosen;
            _current = pick.name;
            if (!Open(pick.f, pick.name)) Say($"   cannot open {pick.name} automatically");
            _at = now + 5; _idle = 0; return;
        }
        Idle(gfm, "nothing enabled");
    }

    static string _lastDecision;
    static readonly HashSet<string> _ended = new();
    static float _endSeenAt = -1;

    static string Probe(string label)
    {
        if (_dir == null) return null;
        try
        {
            var path = PlaytestProbe.Write(_dir, label, State());
            Say($"Probe {label}: {Path.GetFileName(path)}");
            return path;
        }
        catch (Exception e) { Say($"Probe {label} failed: {e.Message}"); return null; }
    }

    /// <summary>Done in the game's list, or seen to end by the driver and no longer waiting to be opened.</summary>
    /// <summary>Remembers the fragments done so far. The game's done list only holds the current step's fragments, so
    /// this runs before every step evaluation (SceneOrderOnEvaluate) and on every check: "after X" still holds once
    /// the step has moved on.</summary>
    public static void NoteFinished(StoryFragmentData f) { var n = NameOf(f); if (n != "?") _everDone.Add(n); }
    /// <summary>A war phase fought by the General Staff without the map (WarSettleBridge): it never opens the war map, so
    /// the "war P T" actions waiting for it would hold back every action after them. They are passed over, with a note.</summary>
    public static void NoteSettled(StoryFragmentData f, int phase)
    {
        if (!Armed) return;
        NoteFinished(f);
        foreach (var a in _actions.Where(x => !x.Done))
        {
            var w = (a.At ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (w.Length >= 2 && w[0] == "war" && w[1] == phase.ToString())
            {
                a.Done = true;
                Say($"Action at \"{a.At}\" passed over: phase {phase} ({NameOf(f)}) was fought by the General Staff, without the map");
            }
        }
    }
    public static void NoteDone()
    {
        var done = GameFlow.DoneStoryFragmentsNames;
        if (done != null) foreach (var d in done) _everDone.Add(d);
    }
    static bool Finished(string name)
    {
        NoteDone();
        return _everDone.Contains(name) || _ended.Contains(name) && GameFlow.EnabledNotDoneStoryFragmentsNames?.Contains(name) != true;
    }
    static readonly HashSet<string> _everDone = new();
    static int _panCount;

    /// <summary>Whether an action's moment has come. "endturn N" actions run from Idle, just before the turn ends.</summary>
    static bool Due(PtAction a, bool endingTurn)
    {
        var w = a.At.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        int I(int i) => i < w.Length && int.TryParse(w[i], out var v) ? v : -1;
        int turn = GameFlow.CurrentTurnNo, step = GameFlow.CurrentStepNo;
        switch (w.Length > 0 ? w[0] : "")
        {
            case "turn":
                if (w.Length >= 4 && w[2] == "step") return turn > I(1) || (turn == I(1) && step >= I(3));
                return turn >= I(1);
            case "after": return w.Length > 1 && Finished(w[1]);
            // "enabled Fragment": the fragment can be opened now (before the driver opens or skips it).
            case "enabled": return w.Length > 1 && GameFlow.EnabledNotDoneStoryFragmentsNames?.Contains(w[1]) == true;
            case "endturn": return endingTurn && turn >= I(1);
            case "war": return PlaytestWar.OnWarMap() && PlaytestWar.PlayerTurn() && PlaytestWar.Phase == I(1) && PlaytestWar.Turn >= I(2);
            // "deploy P": the deployment panel of phase P is up, before the driver deploys the army.
            case "deploy": return PlaytestWar.Deploying() && PlaytestWar.Phase == I(1);
            case "start": return true;
            default: return false;
        }
    }

    /// <summary>Runs the first action that is due (one per step, in order). True if one ran.</summary>
    static bool RunActions(float now, bool endingTurn = false)
    {
        var a = _actions.FirstOrDefault(x => !x.Done);
        if (a == null || !Due(a, endingTurn)) return false;
        a.Done = true;
        Say($"Action at \"{a.At}\" ({(PlaytestWar.OnWarMap() ? PlaytestWar.Where() : $"turn {GameFlow.CurrentTurnNo} step {GameFlow.CurrentStepNo}")})");
        if (!string.IsNullOrEmpty(a.Lua))
        {
            try { VeinsLuaHelper.RunInstant(a.Lua); Say($"  lua: {a.Lua.Replace("\n", " ")}"); }
            catch (Exception e) { Say($"  lua failed: {e.Message}"); }
            // what a scene's end would redraw from the values just set
            try { MapPaintBridge.Refresh("a playtest action set values"); } catch (Exception e) { Say($"  map paints: {e.Message}"); }
        }
        if (!string.IsNullOrEmpty(a.Enact))
        {
            try
            {
                var d = EntityDataManager.DecreesData.ToArray().FirstOrDefault(x => x.NameInDatabase == a.Enact);
                if (d == null) Say($"  enact: no decree {a.Enact}");
                else
                {
                    Say($"  enact {a.Enact}: enabled {d.IsEnabled}, valid {d.IsValid}, enacted {d.IsEnacted}");
                    Decrees.Enact(d);
                    Say($"  enacted: {d.IsEnacted}");
                }
            }
            catch (Exception e) { Say($"  enact failed: {e.Message}"); }
        }
        if (!string.IsNullOrEmpty(a.Sign))
        {
            try
            {
                var d = EntityDataManager.DecreesData.ToArray().FirstOrDefault(x => x.NameInDatabase == a.Sign);
                if (d == null) Say($"  sign: no decree {a.Sign}");
                else
                {
                    var p = Find<ReusableDecreesPanel>(); p.Setup(); p.Show(); p.ShowDecreeDetails(d);
                    Say($"  sign {a.Sign}: the decree panel open on it (enabled {d.IsEnabled}, valid {d.IsValid}, enacted {d.IsEnacted})");
                    _sign = (p, d); _at = now + 2.5f; _idle = 0; return true;
                }
            }
            catch (Exception e) { Say($"  sign failed: {e.Message}"); }
        }
        foreach (var t in a.Capture)
            try { Say("  capture " + PlaytestWar.Capture(t)); } catch (Exception e) { Say($"  capture {t} failed: {e.Message}"); }
        foreach (var t in a.Lose)
            try { Say("  lose " + PlaytestWar.Lose(t)); } catch (Exception e) { Say($"  lose {t} failed: {e.Message}"); }
        if (a.Place.Count > 0) { PlaytestWar.Placements.Clear(); PlaytestWar.Placements.AddRange(a.Place); Say($"  place: {string.Join(", ", a.Place)}"); }
        foreach (var o in a.Order)
            try { Say("  order " + PlaytestWar.Order(o)); } catch (Exception e) { Say($"  order {o} failed: {e.Message}"); }
        foreach (var u in a.Fight)
            try { foreach (var line in PlaytestWar.Fight(u)) Say("  fight " + line); } catch (Exception e) { Say($"  fight {u} failed: {e.Message}"); }
        bool moved = false;
        if (!string.IsNullOrEmpty(a.Focus)) try { Say("  focus " + FocusOn(a.Focus, false)); moved = true; } catch (Exception e) { Say($"  focus {a.Focus} failed: {e.Message}"); }
        if (!string.IsNullOrEmpty(a.Select)) try { Say("  select " + FocusOn(a.Select, true)); moved = true; } catch (Exception e) { Say($"  select {a.Select} failed: {e.Message}"); }
        if (!string.IsNullOrEmpty(a.Click)) try { Say("  click " + ClickButton(a.Click)); moved = true; } catch (Exception e) { Say($"  click {a.Click} failed: {e.Message}"); }
        if (!string.IsNullOrEmpty(a.Map))
            try
            {
                // as the HUD's world map button: the camera goes to the world map's centre, or back to the nation's
                var cam = Managers.Instance.cameraManager;
                Perf.Mark("map " + a.Map);
                if (a.Map == "world") cam.GoToWorldMapCenter(); else cam.GoToMainMapCenter();
                Say($"  map: the camera on the {(a.Map == "world" ? "world" : "national")} map");
                moved = true;
            }
            catch (Exception e) { Say($"  map {a.Map} failed: {e.Message}"); }
        if (!string.IsNullOrEmpty(a.Key))
        {
            var name = a.Key.Length == 1 && char.IsDigit(a.Key[0]) ? "Digit" + a.Key : a.Key;
            if (!Enum.TryParse<UnityEngine.InputSystem.Key>(name, true, out var key) || key == UnityEngine.InputSystem.Key.None)
                Say($"  key: no key {a.Key}");
            else if (!PlaytestCamera.SetKey(key, true)) Say("  key: no keyboard");
            else { _keyUp = key; _keyUpAt = now + 0.25f; Say($"  key: {key} pressed"); }
        }
        if (!string.IsNullOrEmpty(a.Probe)) Probe(a.Probe);
        if (!string.IsNullOrEmpty(a.Shot)) Shot(a.Shot);
        if (!string.IsNullOrEmpty(a.Pan))
        {
            if (!PlaytestWar.OnWarMap()) Say("  pan: not on the war map");
            else
            {
                var label = (a.At.StartsWith("deploy ", StringComparison.Ordinal) ? "deploy" : "turn") + PlaytestWar.Phase + "-" + (_panCount++);
                if (a.Recentre == "2.0.0")
                {
                    // The Zille War 2.0.0's centring: the scroller is left following the tile.
                    var t = WarMapBridge.Middle();
                    if (t != null) Managers.Instance.cameraManager.GoToWarTileCentered(t);
                    Say($"  recentre as 2.0.0 did: GoToWarTileCentered({t?.name}) alone");
                }
                else if (a.Recentre == "kit") { WarMapCamera.EveryShow = false; WarMapCamera.Centre("playtest"); Say("  recentre as the runtime does now (once per phase)"); }
                else if (a.Recentre == "0.1.0")
                {
                    // Story Kit 0.1.0 (modkit 3b2cd76) centred on every deployment panel show: after each unit deployed.
                    WarMapCamera.EveryShow = true; WarMapCamera.Centre("playtest");
                    Say("  recentre as 0.1.0 did: on every deployment panel show, from now on");
                }
                PlaytestCamera.Start(label, a.Pan, PlaytestWar.Deploying() && !a.NoDeploy, a.Deploys, _dir, Say, Shot);
                _at = now; _idle = 0; return true;
            }
        }
        if (!string.IsNullOrEmpty(a.Show))
        {
            try { Show(a.Show, now); } catch (Exception e) { Say($"  show {a.Show} failed: {e.Message}"); }
            if (_shown != null) { _at = now + 0.5f; return true; }
        }
        if (!string.IsNullOrEmpty(a.Talk))
        {
            if (a.Prefer.Count > 0) _prefer = a.Prefer;
            Say($"== talk {a.Talk} again (prefer: {string.Join(" | ", _prefer)})");
            _current = a.Talk; _inTarget = true;
            Find<ConversationPanel>()?.ForceStartConversation(a.Talk);
            _at = now + 6; _idle = 0; return true;
        }
        if (a.End)
        {
            // The end of the story, as after the last turn: the epilogue, then the summary.
            var gfm = UnityEngine.Object.FindObjectOfType<GameFlowManager>();
            if (gfm == null) Say("  end: no game flow");
            else { Say("== end of the story (epilogue, then summary)"); _ending = true; _inTarget = true; gfm.EndGame(); }
            _at = now + 6; _idle = 0; return true;
        }
        if (a.Save) { _saveLabel = a.Probe ?? a.At; _saveStage = 1; _saveAt = now; _saveWar = PlaytestWar.OnWarMap(); _at = now + 1; return true; }
        if (a.Stop) { Stop($"action at \"{a.At}\""); return true; }
        if (a.Assault != null)
        {
            if (a.Assault.Trim().Length == 0) { PlaytestAssault.Stop(); Say("  assault stopped"); }
            else { PlaytestAssault.Start(a.Assault); Say($"  assault on {a.Assault}: every war turn, every action point on taking these cities"); }
        }
        if (a.Checkpoint == "make")
        {
            var pm = Find<PersistenceManager>();
            if (pm == null) Say("  checkpoint: no persistence manager");
            else { pm.CreateCheckpoint(); Say($"  checkpoint made (as a click on a map place's button does): has one {pm.HasCheckpoint()}"); }
        }
        else if (a.Checkpoint == "load")
        {
            var pm = Find<PersistenceManager>();
            var esc = Find<EscapeMenuPanel>();
            var gm = Find<GameManager>();
            if (pm == null || esc == null || gm == null) Say($"  checkpoint: {(pm == null ? "no persistence manager" : esc == null ? "no escape menu" : "no game manager")}");
            else if (!pm.HasCheckpoint()) Say("  checkpoint: the game has no checkpoint to load");
            else
            {
                // The escape menu's Load Last Checkpoint once "are you sure" is answered: its own coroutine, run by the
                // game manager (the menu may be switched off; the coroutine loads the scene, which the manager outlives).
                Say("== load the last checkpoint (the escape menu's button)");
                Shot("before_checkpoint");
                PlaytestWar.Reset();
                _current = null; _inTarget = false;
                gm.StartCoroutine(esc.OnLoadLastCheckpointClickCoroutine());
                _checkpointAt = now; _checkpointLabel = a.Probe ?? a.At;
                _at = now + 10; _idle = 0; return true;
            }
        }
        if (!string.IsNullOrEmpty(a.LoadSave))
        {
            var gm = Find<GameManager>();
            if (gm == null) { Say("  loadSave: no game manager"); }
            else
            {
                // What the escape menu's Main Menu button ends in; the menu steps then load the save as "loadFile".
                Say($"== back to the main menu, then load {a.LoadSave}");
                _loadFile = a.LoadSave; _loadTurn = 0; _current = null; _inTarget = false;
                gm.LoadMainMenu(null);
                _stage = 0; _at = now + 5; _idle = 0; return true;
            }
        }
        _at = now + (a.Capture.Count + a.Lose.Count + a.Order.Count + a.Fight.Count > 0 || moved ? 4 : 1.5f); _idle = 0;
        return true;
    }

    /// <summary>Moves the camera to a war tile (on the war map) or a map place, and with <paramref name="select"/>
    /// selects the place, as a click on it would (its interaction panel opens).</summary>
    static string FocusOn(string name, bool select)
    {
        var cam = Managers.Instance.cameraManager;
        if (PlaytestWar.OnWarMap())
        {
            var tile = UnityEngine.Object.FindObjectsOfType<WarTile>().FirstOrDefault(t => t.name == "Tile_" + name || t.name == name);
            if (tile == null) return $"no war tile {name}";
            // As the game does (WarTileManager.LookAtTile): centre, then let the scroller go, or it follows the tile.
            Managers.Instance.WarTileManager.LookAtTile(tile);
            var tp = tile.transform.position;
            return $"camera on war tile {name} at ({tp.x:0.###}, {tp.z:0.###})";
        }
        var tm = Managers.Instance.tokenManager;
        var tok = tm.GetTokenByTokenDataNameInDatabase(name);
        if (tok == null) return $"no map place {name} on the map";
        // As the game's token cycling does: centre on it, then GoToTokenCentered(null) lets the scroller go.
        cam.GoToTokenCentered(tok);
        cam.GoToTokenCentered(null);
        var p = tok.transform.position;
        var what = $"camera on {name} at ({p.x:0.##}, {p.z:0.##}), shown {tok.gameObject.activeInHierarchy}";
        if (select) { tm.SelectToken(tok); what += ", selected"; }
        return what;
    }

    /// <summary>Clicks the first active button on screen whose text contains <paramref name="text"/>.</summary>
    static string ClickButton(string text)
    {
        foreach (var b in UnityEngine.Object.FindObjectsOfType<UnityEngine.UI.Button>())
        {
            if (!b.isActiveAndEnabled || !b.interactable || !OnScreen(b)) continue;
            var label = string.Join(" ", b.GetComponentsInChildren<Il2CppTMPro.TMP_Text>().Select(t => t.text)).Replace("\n", " ");
            if (label.IndexOf(text, StringComparison.OrdinalIgnoreCase) < 0) continue;
            b.onClick.Invoke();
            return $"\"{label.Trim()}\" ({b.name})";
        }
        return $"no button with \"{text}\" on screen";
    }

    /// <summary>Whether a control can be seen and clicked: a hidden panel keeps its buttons active, behind a canvas
    /// group that is transparent or ignores clicks (a "click" once pressed the closed character customization's Finish).</summary>
    static bool OnScreen(Component c)
    {
        foreach (var g in c.GetComponentsInParent<CanvasGroup>(true))
        {
            if (!g.enabled) continue;
            if (g.alpha <= 0.01f || !g.interactable || !g.blocksRaycasts) return false;
            if (g.ignoreParentGroups) break;
        }
        return true;
    }

    // --- "sign": the decree panel's own button pressed, as the player signs a decree ---
    static (ReusableDecreesPanel panel, DecreeData decree) _sign;

    /// <summary>Photographs the open decree and presses its sign button (the first button on the panel whose words
    /// sign or enact). The game then shows the counsel message and plays the counsel conversation, or enacts it.</summary>
    static void SignPress()
    {
        var (p, d) = _sign;
        _sign = default;
        Shot("sign_" + System.Text.RegularExpressions.Regex.Replace(d.NameInDatabase, @"[^A-Za-z0-9_.-]", "_"));
        var seen = new List<string>();
        foreach (var b in p.GetComponentsInChildren<UnityEngine.UI.Button>(false))
        {
            var label = string.Join(" ", b.GetComponentsInChildren<Il2CppTMPro.TMP_Text>().Select(t => t.text)).Replace("\n", " ").Trim();
            seen.Add($"{b.name} \"{label}\"");
            if (!b.isActiveAndEnabled || !b.interactable || !OnScreen(b)) continue;
            if (!System.Text.RegularExpressions.Regex.IsMatch(label + " " + b.name, "sign|enact", Rx)) continue;
            Say($"  sign {d.NameInDatabase}: pressing \"{label}\" ({b.name})");
            b.onClick.Invoke();
            return;
        }
        Say($"  sign {d.NameInDatabase}: no sign button on the panel; its buttons: {string.Join(", ", seen)}");
    }

    // --- panels opened for a screenshot, closed after it ---
    static Action _shown, _then, _scroll, _close;
    static float _shownAt;
    static string _shownName;

    static void Show(string what, float now)
    {
        var i = what.IndexOf(':');
        string kind = i < 0 ? what : what[..i], name = i < 0 ? "" : what[(i + 1)..];
        _shownName = System.Text.RegularExpressions.Regex.Replace((kind + "_" + name).Trim('_'), @"[^A-Za-z0-9_.-]", "_");
        _shownAt = now + 3;
        // A tutorial the game opened on its own would cover the panel.
        var tut = Find<TutorialPanel>();
        if (tut != null && tut.IsShowing()) { Say("  closing a tutorial panel first"); tut.OnCloseButtonClick(); }
        switch (kind)
        {
            case "news":
            {
                // "news" shows the panel as it opens; "news:Name" opens the newspaper that holds the article and
                // scrolls to it, expanded.
                var p = Find<NewsPanel>(); p.Setup(); p.Show(); _shown = () => p.OnCloseButtonClick();
                if (name.Length > 0) _then = () => Say("  " + ShowArticle(p, name));
                break;
            }
            case "overview":
            {
                var p = Find<OverviewPanel>(); p.Setup(); p.Show();
                // "overview:Military" opens a category on its first page; "overview:Military/1" on another (1: situations);
                // "overview:Military/0/Brenas" also selects the entry whose title holds the text and scrolls it into view.
                // The entries the page lists are written to the transcript.
                var parts = name.Split('/');
                if (Enum.TryParse<OverviewCategoryType>(parts[0], out var cat)) p.GoToOverviewPage(cat, parts.Length > 1 && int.TryParse(parts[1], out var pg) ? pg : 0);
                string want = parts.Length > 2 ? parts[2] : null;
                _then = () => Say("  " + OverviewEntries(p, want));
                if (want != null) _scroll = () => OverviewEntries(p, want, quiet: true);
                _shown = () => p.OnCloseButtonClick(); break;
            }
            case "report":
            {
                var r = EntityDataManager.ReportsData.ToArray().FirstOrDefault(x => x.NameInDatabase == name);
                var p = Find<ReportPanel>(); p.SetupDefault(r); _shown = () => p.OnCloseButtonClick(); break;
            }
            case "decree":
            {
                var d = EntityDataManager.DecreesData.ToArray().FirstOrDefault(x => x.NameInDatabase == name);
                var p = Find<ReusableDecreesPanel>(); p.Setup(); p.Show(); p.ShowDecreeDetails(d); _shown = () => p.OnCloseButtonClick(); break;
            }
            case "graph":
            {
                // A graph panel (The Neutral Lens's TV Ratings), as the HUD's toggle opens it.
                var d = EntityDataManager.GraphPanelData.ToArray().FirstOrDefault(x => x.NameInDatabase == name);
                var p = Find<GraphPanel>(); p.Setup(d); p.Show(); _shown = () => p.OnCloseButtonClick(); break;
            }
            case "reminder":
            {
                // A reminder panel (Sordland's Current Proposal), as its toggle on the right opens it.
                var d = EntityDataManager.ReminderPanelData.ToArray().FirstOrDefault(x => x.NameInDatabase == name);
                var p = Find<ReminderPanel>(); p.Setup(d); p.Show(); _shown = () => p.OnCloseButtonClick(); break;
            }
            case "collection":
            {
                // The escape menu's Collections page, as its button opens it, a second after the menu has opened; with
                // a keepsake's name, the page selects it (its picture in the list, its text and the date it was given).
                var p = Find<EscapeMenuPanel>();
                if (p == null) { Say("  show collection: no escape menu"); return; }
                if (name.Length > 0)
                {
                    var item = EntityDataManager.CollectionItemData.ToArray().FirstOrDefault(x => x.NameInDatabase == name);
                    var flag = item?.CollectionItemProperties?.IsUnlockedVariable;
                    Say(item == null ? $"  show collection: no keepsake {name}" : $"  keepsake {name}: {flag} = {(flag == null ? "?" : PlaytestProbe.Var(flag)?.ToJsonString())}");
                }
                p.Show();
                float t0 = now; int step = 0; _shownAt = now + 4.5f;
                void Try(string what, Action a) { try { a(); } catch (Exception e) { Say($"  collection: {what} failed: {e.GetType().Name}: {e.Message}"); } }
                _scroll = () =>
                {
                    float t = Time.realtimeSinceStartup - t0;
                    if (step == 0 && t > 1.2f) { step = 1; Try("the Collections button", () => p.OnCollectionsClick()); }
                    else if (step == 1 && t > 2.4f)
                    {
                        step = 2;
                        Say($"  collections page showing: {p.IsCollectionsPageShowing()}");
                        if (name.Length > 0) Try("selecting " + name, () => p.collectionsPage.SelectCollectionItem(name));
                    }
                };
                // Back from the page to the menu, then the menu closed.
                _shown = () => { try { p.OnHeaderBackClick(); } catch { } p.Hide(); }; break;
            }
            case "bill":
            {
                // A bill as it lies on the desk to be signed.
                var d = EntityDataManager.BillsData.ToArray().FirstOrDefault(x => x.NameInDatabase == name);
                var p = Find<BillPanel>(); p.Setup(d); p.Show(); _shown = () => p.Hide(); break;
            }
            case "profile": { var p = Find<CharacterDetailsPanel>(); p.Setup(); p.Show(); _shown = () => p.OnCloseButtonClick(); break; }
            case "country": { var p = Find<CountryDetailsPanel>(); p.Setup(); p.Show(); _shown = () => p.OnCloseButtonClick(); break; }
            case "summary": { var p = Find<SummaryPanel>(); p.Setup(); p.Show(); _shown = () => p.Hide(); break; }
            case "credits": { var p = Find<CreditsPanel>(); p.Show(name); _shown = () => p.OnMainMenuClick(); break; }
            case "decrees":
            {
                // The page of decrees signed once (Sordland's).
                var d = EntityDataManager.OneTimeDecreesPanelData.ToArray().FirstOrDefault(x => x.NameInDatabase == name);
                var p = Find<OneTimeDecreesPanel>(); p.Setup(d); p.Show(); _shown = () => p.Hide(); break;
            }
            case "menu":
            {
                // "menu": the escape menu; "menu:OnOptionsClick" also presses that button of it (the panel's method of
                // that name), "menu:OnOptionsClick,OnGraphicsClick" one after the other.
                var p = Find<EscapeMenuPanel>(); p.Show();
                var press = name.Split(',', StringSplitOptions.RemoveEmptyEntries); float t0 = now; int step = 0;
                _shownAt = now + 2 + 1.2f * press.Length;
                _scroll = () =>
                {
                    if (step >= press.Length || Time.realtimeSinceStartup - t0 < 1.2f * (step + 1)) return;
                    var m = typeof(EscapeMenuPanel).GetMethods().FirstOrDefault(x => x.Name == press[step] && x.GetParameters().Length == 0);
                    try { m?.Invoke(p, null); Say($"  menu: {press[step]}{(m == null ? ": no such button" : "")}"); } catch (Exception e) { Say($"  menu: {press[step]} failed: {(e.InnerException ?? e).Message}"); }
                    step++;
                };
                _shown = () => { if (press.Length > 0) try { p.OnHeaderBackClick(); } catch { } p.Hide(); }; break;
            }
            case "place":
            {
                // A map place's information panel: its title, picture and description.
                var d = Managers.Instance.tokenManager.GetTokenDataByTokenDataNameInDatabase(name);
                var p = Find<TokenInformationPanel>(); p.Setup(d); p.Show(); _shown = () => p.OnCloseButtonClick();
                break;
            }
            case "codex":
            {
                // The panel opens on its menu page; the entry page is set up and shown once it is open.
                var p = Find<CodexPanel>(); p.Setup(); p.Show(); _shown = () => p.OnCloseButtonClick();
                _then = () => Say("  " + ShowCodexEntry(p, name));
                break;
            }
            case "journal":
            {
                // The journal on its Decisions page; "journal:text" also says whether an entry holding the text is listed
                // and scrolls it into view.
                // Opened as the HUD's journal button opens it; the panel's own Show alone leaves it off screen.
                var p = Find<JournalPanel>();
                var nav = Find<NavigationPanel>();
                // The journal button: its toggle turned on, as a click turns it (the toggle's listeners open the panel).
                var jt = nav?.journalToggle?.toggle;
                if (jt != null) jt.isOn = true; else if (nav != null) nav.OnJournalToggleValueChanged(true); else { p.Setup(); p.Show(); }
                try { p.OnCategoryChanged(0); } catch { }
                _then = () => Say($"  {JournalEntries(p, name)} (panel showing {p.IsShowing()}, journal button {(jt != null ? jt.isOn.ToString() : "not found")})");
                if (name.Length > 0) _scroll = () => JournalEntries(p, name, quiet: true);
                _shown = () => { if (jt != null) jt.isOn = false; else if (nav != null) nav.OnJournalToggleValueChanged(false); else p.OnCloseButtonClick(); }; break;
            }
            case "connections":
            {
                // The government panel, opened as its HUD button opens it; "connections:Page_Council" turns to a page.
                // The posts each page lists, and who holds them, are written to the transcript.
                var p = Find<ConnectionsPanel>();
                var nav = Find<NavigationPanel>();
                // its toggle turned on, as a click turns it (the toggle's listeners open the panel)
                var ct = nav?.connectionsToggle?.toggle;
                if (ct != null) ct.isOn = true; else if (nav != null) nav.OnConnectionsToggleValueChanged(true); else { p.Setup(); p.Show(); }
                _then = () =>
                {
                    if (name.Length > 0) try { p.GoToConnectionsPage(name); } catch (Exception e) { Say($"  connections: no page {name} ({e.Message})"); }
                    Say($"  {ConnectionPosts()} (panel showing {p.IsShowing()}, button {(ct != null ? ct.isOn.ToString() : "not found")})");
                };
                _shown = () => { if (ct != null) ct.isOn = false; else if (nav != null) nav.OnConnectionsToggleValueChanged(false); else p.OnCloseButtonClick(); }; break;
            }
            case "tutorial":
            {
                // A tutorial (help) panel, as "Open tutorial panel" opens it; "tutorial:Name/2" turns to its third page.
                var parts = name.Split('/');
                var p = Find<TutorialPanel>(); p.SetupAndShowTutorialPanel(parts[0]);
                if (parts.Length > 1 && int.TryParse(parts[1], out var pg)) for (int k = 0; k < pg; k++) p.IncrementPageIndex(1);
                _shownName = "tutorial_" + System.Text.RegularExpressions.Regex.Replace(name, @"[^A-Za-z0-9_.-]", "_");
                _shown = () => p.OnCloseButtonClick(); break;
            }
            default: Say($"  show: unknown panel {what}"); return;
        }
        Say($"  show {what}");
    }

    /// <summary>Each page of the government panels and its posts: "Page: Post = person (name), …".</summary>
    static string ConnectionPosts()
    {
        var people = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var c in EntityDataManager.ConnectionData) if (c != null) people[c.NameInDatabase] = c.ConnectionProperties?.Name;
        var posts = new Dictionary<string, ConnectionPositionData>(StringComparer.Ordinal);
        foreach (var c in EntityDataManager.ConnectionPositionData) if (c != null) posts[c.NameInDatabase] = c;
        string Post(string n) => posts.TryGetValue(n, out var c) ? $"{c.ConnectionPositionProperties?.Name} = {c.ConnectionPositionProperties?.AssignedConnection}{(people.TryGetValue(c.ConnectionPositionProperties?.AssignedConnection ?? "", out var who) ? $" ({who})" : "")}" : $"{n}: not found";
        var o = new List<string>();
        foreach (var pg in EntityDataManager.AdvisorsPageData) if (pg != null && Watched(pg.NameInDatabase))
        {
            var names = new List<string>();
            var ps = pg.AdvisorsPageProperties?.Positions;
            if (ps != null) foreach (var n in ps) names.Add(Post(n));
            o.Add($"{pg.NameInDatabase}: " + string.Join(" | ", names));
        }
        return o.Count > 0 ? string.Join("\n  ", o) : "connections: no watched page";
    }
    static bool Watched(string n) => PlaytestProbe.Watch.Count == 0 || PlaytestProbe.Watch.Any(w => n?.StartsWith(w, StringComparison.Ordinal) == true);

    static string ShowArticle(NewsPanel p, string name)
    {
        var news = EntityDataManager.NewsData.ToArray().FirstOrDefault(x => x.NameInDatabase == name);
        if (news == null) return $"news: no article {name}";
        var paper = news.NewsProperties?.Newspaper;
        var toggles = p.instantitatedTemplateNewsCategoryToggles;
        int index = -1;
        for (int i = 0; toggles != null && i < toggles.Count; i++)
            if (toggles[i]?.GetNewsCategoryData()?.NameInDatabase == paper) { index = i; toggles[i].SetToggleState(true); }
        if (index < 0) return $"news: {name} is in {paper}, which the news panel doesn't list now (enabled {news.IsEnabled})";
        p.OnNewsCategoryChanged(index);
        var arts = p.instantitatedTemplateNewsArticles;
        TemplateNewsArticle art = null;
        for (int i = 0; arts != null && i < arts.Count; i++) if (arts[i]?.GetNewsData()?.NameInDatabase == name) art = arts[i];
        if (art == null) return $"news: {paper} is open, but {name} isn't on its page (enabled {news.IsEnabled}, turn {news.TurnNo})";
        try { art.OnNewsDescriptionExpandedValueChanged(true); } catch { }
        // The panel lays itself out over the next frames (and resets its scroll as it opens), so the scroll is set
        // again on each tick until the screenshot.
        _scroll = () => ScrollTo(p, art);
        return $"news: {paper} open at {name} ({ScrollTo(p, art)})";
    }

    /// <summary>The entries the Overview page lists (active ones, in order); with a text, the first whose title holds it is
    /// selected and scrolled into view.</summary>
    static string OverviewEntries(OverviewPanel p, string want, bool quiet = false)
    {
        var titles = new List<string>();
        TemplateOverviewEntry hit = null;
        foreach (var e in p.GetComponentsInChildren<TemplateOverviewEntry>(false))
        {
            var t = string.Join(" ", e.GetComponentsInChildren<Il2CppTMPro.TMP_Text>().Select(x => x.text)).Replace("\n", " ").Trim();
            titles.Add(t);
            if (hit == null && want != null && t.IndexOf(want, StringComparison.OrdinalIgnoreCase) >= 0) hit = e;
        }
        string what = $"overview lists {titles.Count}: {string.Join(" | ", titles)}";
        if (want == null) return what;
        if (hit == null) return what + $"; no entry holds \"{want}\"";
        try { if (!quiet) hit.GetToggle().isOn = true; } catch { }
        try
        {
            Canvas.ForceUpdateCanvases();
            var sr = hit.GetComponentInParent<UnityEngine.UI.ScrollRect>();
            if (sr != null)
            {
                var content = sr.content; var view = sr.viewport != null ? sr.viewport : sr.transform.Cast<RectTransform>();
                var corners = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<Vector3>(4);
                hit.transform.Cast<RectTransform>().GetWorldCorners(corners);
                var at = content.rect.yMax - content.InverseTransformPoint(corners[1]).y - 10;
                var room = content.rect.height - view.rect.height;
                if (room > 0) sr.verticalNormalizedPosition = Mathf.Clamp01(1 - (float)at / room);
            }
        }
        catch (Exception e) { return what + $"; selected \"{want}\", no scroll: {e.Message}"; }
        return what + $"; selected \"{want}\"";
    }

    static string ScrollTo(NewsPanel p, TemplateNewsArticle art)
    {
        try
        {
            // Scroll so the article is at the top of the view.
            Canvas.ForceUpdateCanvases();
            var sr = p.scrollRect; var content = sr.content; var view = sr.viewport != null ? sr.viewport : sr.transform.Cast<RectTransform>();
            // The article's top edge in the content's space, measured down from the content's top.
            var corners = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<Vector3>(4);
            art.transform.Cast<RectTransform>().GetWorldCorners(corners);
            // A little room above the headline, so it isn't cut by the top of the view.
            var at = content.rect.yMax - content.InverseTransformPoint(corners[1]).y - 40;
            var room = content.rect.height - view.rect.height;
            if (room > 0) sr.verticalNormalizedPosition = Mathf.Clamp01(1 - (float)at / room);
            return $"scrolled {at:0} of {room:0} px";
        }
        catch (Exception e) { return $"no scroll: {e.Message}"; }
    }

    /// <summary>The entries the journal lists (the last ones, in order); with a text, whether one holds it, scrolled into view.</summary>
    static string JournalEntries(JournalPanel p, string want, bool quiet = false)
    {
        var texts = new List<string>();
        TemplateJournalEntry hit = null;
        foreach (var e in p.GetComponentsInChildren<TemplateJournalEntry>(false))
        {
            var t = string.Join(" ", e.GetComponentsInChildren<Il2CppTMPro.TMP_Text>().Select(x => x.text)).Replace("\n", " ").Trim();
            texts.Add(t);
            if (hit == null && want.Length > 0 && t.IndexOf(want, StringComparison.OrdinalIgnoreCase) >= 0) hit = e;
        }
        string what = $"journal lists {texts.Count}: {string.Join(" | ", texts.TakeLast(10))}";
        if (want.Length == 0) return what;
        if (hit == null) return what + $"; no entry holds \"{want}\"";
        // Its turn opened (the journal lists turns folded), as a click on the turn's heading opens it.
        if (!quiet)
            try
            {
                var turn = hit.GetComponentInParent<TemplateJournalTurn>();
                var tg = turn?.GetComponentInChildren<UnityEngine.UI.Toggle>();
                if (tg != null) tg.isOn = true; else turn?.OnJournalTurnValueChanged(true);
            }
            catch { }
        try
        {
            Canvas.ForceUpdateCanvases();
            var sr = hit.GetComponentInParent<UnityEngine.UI.ScrollRect>();
            if (sr != null)
            {
                var content = sr.content; var view = sr.viewport != null ? sr.viewport : sr.transform.Cast<RectTransform>();
                var corners = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<Vector3>(4);
                hit.transform.Cast<RectTransform>().GetWorldCorners(corners);
                var at = content.rect.yMax - content.InverseTransformPoint(corners[1]).y - 40;
                var room = content.rect.height - view.rect.height;
                if (room > 0) sr.verticalNormalizedPosition = Mathf.Clamp01(1 - (float)at / room);
            }
        }
        catch { }
        return quiet ? "" : what + $"; \"{want}\" is listed";
    }

    static string ShowCodexEntry(CodexPanel p, string name)
    {
        var e = EntityDataManager.CodexEntriesData.ToArray().FirstOrDefault(x => x.NameInDatabase == name);
        if (e == null) return $"codex: no entry {name}";
        p.GoToCodexEntry(e);
        if (p.currentCodexPanelPage != CodexPanel.CodexPanelPage.Entry)
        {
            // Not reachable through the menu (not unlocked in this campaign): open its page directly.
            p.codexEntryPage.Setup(e, true);
            p.OnCodexPanelPageChange((int)CodexPanel.CodexPanelPage.Entry);
        }
        return $"codex: {name} open ({p.currentCodexPanelPage}, entry {p.codexEntryPage.GetCodexEntryData()?.NameInDatabase})";
    }

    // --- save, load that save, probe again ---
    static float _checkpointAt = -1;
    static string _checkpointLabel;

    /// <summary>After "checkpoint": "load": waits for the game scene to be back (the game flow there and no scene
    /// loading), then photographs and probes it.</summary>
    static void CheckpointBack(float now)
    {
        var gm = Find<GameManager>();
        bool ready = gm != null && !gm.IsInMainMenu() && UnityEngine.Object.FindObjectOfType<GameFlowManager>() != null && GameFlow.CurrentTurnNo > 0
            && now - _checkpointAt > 12;
        if (!ready)
        {
            if (now - _checkpointAt > 180) { Say($"Checkpoint: the game did not come back: {State()}"); _checkpointAt = -1; }
            else _at = now + 2;
            return;
        }
        _checkpointAt = -1;
        Say($"Checkpoint loaded: turn {GameFlow.CurrentTurnNo} step {GameFlow.CurrentStepNo}{(PlaytestWar.OnWarMap() ? ", on the war map" : "")}");
        Shot("checkpoint_loaded");
        Probe(_checkpointLabel + "-checkpoint");
        _at = now + 3;
    }

    static int _saveStage;
    static float _saveAt;
    static string _saveLabel;
    static bool _saveWar;
    static HashSet<string> _savesBefore;

    static void SaveReload(float now)
    {
        var pm = Find<PersistenceManager>();
        if (pm == null) { Say("Save: no persistence manager"); _saveStage = 0; return; }
        switch (_saveStage)
        {
            case 1:
                _savesBefore = new HashSet<string>(pm.AllSaveFiles.ToArray().Select(f => f?.path ?? ""));
                Say($"Save: manual save \"ModKit {_saveLabel}\" ({_savesBefore.Count} save files before)");
                pm.ManualSave("ModKit " + _saveLabel, null);
                _saveStage = 2; _saveAt = now; _at = now + 4; return;
            case 2:
            {
                var made = pm.AllSaveFiles.ToArray().Where(f => f != null && !_savesBefore.Contains(f.path ?? "")).ToList();
                if (made.Count == 0)
                {
                    if (now - _saveAt > 40) { Say("Save: no new save file appeared; not reloading"); _saveStage = 0; }
                    else _at = now + 2;
                    return;
                }
                var file = made.OrderByDescending(f => f.LastModified).First();
                Say($"Save: written {file.fileName} (campaign {file.saveData?.campaignName}, turn {file.saveData?.turnNo}); loading it");
                Shot("before_reload");
                // As the game's own load page does it: the scene again, then the save (LoadSaveFile alone only puts the
                // variables back, and the step is never evaluated again).
                UnityEngine.Object.FindObjectOfType<GameManager>().LoadScene(file.saveData.sceneBuildIndex, (UnityEngine.Events.UnityAction)(() => { pm.ResetProloguePlayerPrefs(); pm.LoadSaveFile(file); }));
                _saveStage = 3; _saveAt = now; _at = now + 20; return;
            }
            case 3:
            {
                bool ready = UnityEngine.Object.FindObjectOfType<GameFlowManager>() != null && GameFlow.CurrentTurnNo > 0;
                if (_saveWar) ready = ready && PlaytestWar.OnWarMap() && (PlaytestWar.PlayerTurn() || Find<WarDeploymentPanel>()?.IsShowing() == true);
                if (!ready)
                {
                    if (now - _saveAt > 120) { Say($"Save: the game did not come back after loading: {State()}"); _saveStage = 0; }
                    else _at = now + 2;
                    return;
                }
                _saveStage = 0;
                Shot("reloaded");
                Probe(_saveLabel + "-reloaded");
                _at = now + 2; return;
            }
        }
    }

    static int _assignStage;

    /// <summary>Answers an assignment panel, step by step: lists its entries (photographed), picks them, photographs
    /// the picks, then Finish. "picks" {"Panel": 2} picks the first 2 entries it can afford (0: none), {"Panel":
    /// "Agnolia, Qinal"} the entries whose name or title holds each text (a regex); without picks, the first it can
    /// afford. Entries committed earlier stay as they are: the driver never recalls one.</summary>
    static void Assign(AssignmentPanel p, float now)
    {
        string pname = "?"; try { pname = p.currentAssignmentPanelData?.NameInDatabase ?? "?"; } catch { }
        var entries = new List<TemplateAssignmentEntry>();
        if (p.instantiatedEntries != null) foreach (var e in p.instantiatedEntries) if (e != null && e.gameObject.activeInHierarchy) entries.Add(e);
        string Name(TemplateAssignmentEntry e) { try { return e.currentEntryData?.NameInDatabase ?? "?"; } catch { return "?"; } }
        string Title(TemplateAssignmentEntry e) { try { return e.title?.text ?? ""; } catch { return ""; } }
        string Stat() { try { return p.hasStat ? $"{p.statTitle?.text} {p.currentStatValue}" : "no stat"; } catch { return "?"; } }
        string Counter() { try { return p.assignedCounterText?.text ?? ""; } catch { return ""; } }
        bool Free(TemplateAssignmentEntry e) => !e.IsSelected() && !e.IsLocked() && e.toggle != null && e.toggle.interactable;
        _idle = 0;
        switch (_assignStage)
        {
            case 0:
            {
                _assignStage = 1;
                Shot("assignment");
                Say($"Assignment panel {pname} \"{p.title?.text}\" ({Stat()}, {Counter()}): [{string.Join(" | ", entries.Select(e => $"{Title(e)} ({Name(e)}, cost {e.GetCost()}{(e.IsSelected() ? ", assigned" : "")}{(e.IsLocked() ? ", locked" : "")}{(e.WasPreCommitted() ? ", sent before" : "")})"))}]");
                _at = now + 1; return;
            }
            case 1:
            {
                _assignStage = 2;
                int max = 0; try { max = p.currentAssignmentPanelData?.AssignmentPanelProperties?.MaximumSelectionCount ?? 0; } catch { }
                var want = _picks.TryGetValue(pname, out var w) ? w.Trim() : "1";
                var chosen = new List<TemplateAssignmentEntry>();
                if (int.TryParse(want, out var n))
                    foreach (var e in entries) { if (chosen.Count >= n) break; if (Free(e) && p.CanAfford(e.GetCost())) { Pick(e); if (e.IsSelected()) chosen.Add(e); } }
                else
                    foreach (var rx in want.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                    {
                        var e = entries.FirstOrDefault(x => System.Text.RegularExpressions.Regex.IsMatch(Name(x), rx, Rx) || System.Text.RegularExpressions.Regex.IsMatch(Title(x), rx, Rx));
                        if (e == null) { Say($"  assignment: no entry like \"{rx}\""); continue; }
                        if (!Free(e)) { Say($"  assignment: {Name(e)} can't be picked{(e.IsSelected() ? " (already assigned)" : "")}"); continue; }
                        Pick(e);
                        if (e.IsSelected()) chosen.Add(e); else Say($"  assignment: {Name(e)} not taken (cost {e.GetCost()}, {Stat()})");
                    }
                Say($"Assignment {pname}: picked [{string.Join(", ", chosen.Select(Name))}] ({Stat()}, {Counter()}{(max > 0 ? $", at most {max}" : "")})");
                _at = now + 1; return;
            }
            case 2:
                _assignStage = 3; Shot("assignment_picked"); _at = now + 1; return;
            default:
                // Finish, once (a second could apply the assignments twice); the panel asks "Are you sure?", which
                // the confirmation handler answers. Should it stay up, it is closed as its close button would.
                if (_assignStage == 3) { Say($"Assignment {pname}: finish"); p.OnFinish(); _assignStage = 4; _at = now + 3; return; }
                if (_assignStage++ < 8) { _at = now + 2; return; }
                Say($"Assignment {pname}: still open after Finish; closed");
                try { p.OnCloseButtonClick(); } catch (Exception e) { Say("  close: " + e.Message); }
                _assignStage = 0; _at = now + 3; return;
        }

        // As a click on the entry: its toggle, which tells the panel (OnEntryToggled); the panel refuses what it can't afford.
        static void Pick(TemplateAssignmentEntry e) { try { e.toggle.isOn = true; } catch { } }
    }

    static int _idleRounds;
    static float _lastLineAt, _stallShotAt, _warWaitSince, _warWaitSaid;
    static int _pagedTurns, _retries, _summaryStage;
    static readonly HashSet<string> _pagedTicked = new(), _pagedShot = new();
    static string _decisionShot, _billShot;

    /// <summary>Ticks options of the paged panel's current page: "1,3" (by number, among the page's options); a
    /// carousel page turns to the first number.</summary>
    static string TickOptions(PagedDecisionPanel p, string want)
    {
        var page = p.currentTemplatePagedDecisionsPage;
        if (page == null) return "no page";
        // "3|1||2,4": the options of each page in turn (an empty part ticks nothing there); without "|", the same on every page
        if (want.Contains('|')) { var per = want.Split('|'); want = p.currentPageIndex < per.Length ? per[p.currentPageIndex] : ""; }
        var nums = want.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(x => int.TryParse(x, out var k) ? k : 0).Where(k => k > 0).ToList();
        var opts = page.GetComponentsInChildren<TemplateMultipleChoiceOption>().Where(o => o.gameObject.activeInHierarchy).ToList();
        var said = new List<string>();
        foreach (var k in nums)
        {
            if (k > opts.Count) { said.Add($"no option {k}"); continue; }
            var t = opts[k - 1].GetComponentInChildren<UnityEngine.UI.Toggle>();
            if (t == null || !t.interactable) { said.Add($"option {k} can't be ticked"); continue; }
            t.isOn = true;
            said.Add($"ticked {k} {opts[k - 1].GetCurrentChoiceData()?.NameInDatabase}");
        }
        var car = page.GetComponentInChildren<TemplateCarouselChoiceOption>();
        if (car != null && nums.Count > 0 && nums[0] > 1) { car.IncrementIndex(nums[0] - 1); said.Add($"carousel turned to {nums[0]}"); }
        return said.Count > 0 ? string.Join("; ", said) : "nothing to tick";
    }

    static bool _scrolledNow;
    static readonly HashSet<string> _pagedScrolled = new(), _pagedScrollShot = new();
    static bool ScrollPageToEnd(PagedDecisionPanel p)
    {
        _scrolledNow = false;
        try
        {
            foreach (var sr in p.GetComponentsInChildren<UnityEngine.UI.ScrollRect>())
            {
                if (sr == null || !sr.gameObject.activeInHierarchy || sr.content == null || sr.viewport == null) continue;
                if (sr.content.rect.height <= sr.viewport.rect.height + 4) continue;
                sr.verticalNormalizedPosition = 0f;
                _scrolledNow = true;
            }
        }
        catch { }
        return _scrolledNow;
    }

    static string PanelValues(PagedDecisionPanel p)
    {
        try { return $" (bar {p.currentPanelBarValue}, counter {p.currentPanelCounterValue})"; } catch { return ""; }
    }
    static Choice _chosen;
    static float _chosenAt;

    static void Idle(GameFlowManager gfm, string why)
    {
        if (++_idle < 6) return;
        _idle = 0;
        var turn = GameFlow.CurrentTurn;
        bool lastStep = turn != null && GameFlow.CurrentStepNo >= turn.Steps.Count;
        if (gfm != null && lastStep && RunActions(Time.realtimeSinceStartup, endingTurn: true)) { _idle = 6; return; }
        if (gfm != null && lastStep)
        {
            Say($"End turn {GameFlow.CurrentTurnNo} ({why})");
            // As the player does: the end-turn button if the game shows it. Ending the turn from code leaves that
            // button up, and on the war map the same panel is the end-of-phase button.
            var cont = Find<ContinueButtonPanel>();
            if (cont != null && cont.IsShowing()) cont.OnContinueButtonClick(); else gfm.EndTurn();
            _at = Time.realtimeSinceStartup + 12;
            return;
        }
        Say($"Waiting ({why}): {State()}");
        if (_idleRounds++ % 3 == 0) Shot("idle");
    }

    /// <summary>What is on screen: scene, flow position, and the UI panels that report showing.</summary>
    static string State()
    {
        var showing = new List<string>();
        foreach (var mb in UnityEngine.Object.FindObjectsOfType<MonoBehaviour>())
        {
            var panel = mb.TryCast<IUIPanel>();
            if (panel == null) continue;
            try { if (panel.IsShowing()) showing.Add(mb.GetIl2CppType().Name); } catch { }
        }
        var scene = UnityEngine.SceneManagement.SceneManager.GetActiveScene().name;
        return $"scene {scene}, turn {GameFlow.CurrentTurnNo} step {GameFlow.CurrentStepNo}, dialogue {VeinsRuntimeManager.IsDialogueActive}, panels [{string.Join(", ", showing.Distinct())}]";
    }

    static bool Open(StoryFragmentData f, string name)
    {
        if (f.TryCast<ConversationData>() != null) { Find<ConversationPanel>()?.ForceStartConversation(name); return true; }
        if (f.TryCast<DecisionData>() != null) { Find<DecisionPanel>()?.ForceStartDecision(name); return true; }
        if (f.TryCast<BillData>() != null) { Find<BillPanel>()?.ForceStartBill(name); return true; }
        // A narration event (The Neutral Lens's events and broadcasts): as its map place's button does. Setup begins the
        // story fragment; the panel finishes it when the narration ends.
        if (f.TryCast<NarrationData>() is { } n && Find<NarrationPanel>() is { } np) { np.Setup(n, null); return true; }
        if (f.TryCast<WarFragmentData>() is { } w && Managers.Instance?.WarFlowManager is { } wf)
        {
            // As the map place's button does: a checkpoint, then the war phase.
            try { Find<PersistenceManager>()?.CreateCheckpoint(); } catch { }
            wf.SetupWarFragment(w);
            return true;
        }
        return false;
    }

    public static string NameOf(StoryFragmentData f) =>
        f?.TryCast<ConversationData>()?.NameInDatabase ?? f?.TryCast<DecisionData>()?.NameInDatabase ??
        f?.TryCast<BillData>()?.NameInDatabase ?? f?.TryCast<NarrationData>()?.NameInDatabase ??
        f?.TryCast<WarFragmentData>()?.NameInDatabase ?? "?";

    static void Respond(MonoBehaviour h, Choice c)
    {
        if (h.TryCast<ConversationHandler>() is { } a) a.OnResponseClick(c);
        else if (h.TryCast<PrologueEpilogueConversationHandler>() is { } b) b.OnResponseClick(c);
        else if (h.TryCast<NarrationConversationHandler>() is { } n) n.OnResponseClick(c);
    }

    static void Continue(MonoBehaviour h)
    {
        if (h.TryCast<ConversationHandler>() is { } a) a.OnContinue();
        else if (h.TryCast<PrologueEpilogueConversationHandler>() is { } b) b.OnContinue();
        else if (h.TryCast<NarrationConversationHandler>() is { } n) n.OnContinue();
    }
}

[HarmonyPatch(typeof(ConversationHandler), nameof(ConversationHandler.OnConversationLine))]
static class PtLine1 { static void Postfix(ConversationHandler __instance, DialogueLine line) => Playtest.OnLine(__instance, line); }
[HarmonyPatch(typeof(PrologueEpilogueConversationHandler), nameof(PrologueEpilogueConversationHandler.OnConversationLine))]
static class PtLine2 { static void Postfix(PrologueEpilogueConversationHandler __instance, DialogueLine line) => Playtest.OnLine(__instance, line); }
[HarmonyPatch(typeof(NarrationConversationHandler), nameof(NarrationConversationHandler.OnConversationLine))]
static class PtLine3 { static void Postfix(NarrationConversationHandler __instance, DialogueLine line) => Playtest.OnLine(__instance, line); }
[HarmonyPatch(typeof(ConversationHandler), nameof(ConversationHandler.OnConversationResponseMenu))]
static class PtChoice1 { static void Postfix(ConversationHandler __instance, Il2CppSystem.Collections.Generic.List<Choice> responses) => Playtest.OnChoices(__instance, responses); }
[HarmonyPatch(typeof(PrologueEpilogueConversationHandler), nameof(PrologueEpilogueConversationHandler.OnConversationResponseMenu))]
static class PtChoice2 { static void Postfix(PrologueEpilogueConversationHandler __instance, Il2CppSystem.Collections.Generic.List<Choice> responses) => Playtest.OnChoices(__instance, responses); }
[HarmonyPatch(typeof(NarrationConversationHandler), nameof(NarrationConversationHandler.OnConversationResponseMenu))]
static class PtChoice3 { static void Postfix(NarrationConversationHandler __instance, Il2CppSystem.Collections.Generic.List<Choice> responses) => Playtest.OnChoices(__instance, responses); }

/// <summary>Music, sounds and the camera, as a scene's cues play them: written to the transcript. (Whether the game has
/// the track shows in the game's own log: a name it doesn't have is reported there by the AudioManager.)</summary>
[HarmonyPatch(typeof(AudioManager), nameof(AudioManager.PlayMusic), new[] { typeof(string), typeof(string) })]
static class PtMusic { static void Postfix(string introTrackName, string loopTrackName) { try { Playtest.Cue($"Music: {introTrackName} / {loopTrackName}"); Playtest.CueState(introTrackName); } catch { } } }
[HarmonyPatch(typeof(AudioManager), nameof(AudioManager.PlaySoundEffect))]
static class PtSound { static void Postfix(string trackName) { try { Playtest.Cue("Sound: " + trackName); Playtest.CueState(trackName); } catch { } } }
[HarmonyPatch(typeof(AudioManager), nameof(AudioManager.StopMusic))]
static class PtStopMusic { static void Postfix() { try { Playtest.Cue("Music stopped"); } catch { } } }
[HarmonyPatch(typeof(CameraManager), nameof(CameraManager.LookAt), new[] { typeof(string) })]
static class PtLookAt { static void Postfix(string targetTransformName) { try { Playtest.Cue("Camera looks at " + targetTransformName); } catch { } } }

/// <summary>A fragment the game finishes is remembered at once (the step may move on before the driver looks).</summary>
[HarmonyPatch(typeof(GameFlowManager), nameof(GameFlowManager.FinishStoryFragment))]
static class PtFinish { static void Prefix(StoryFragmentData __0) { try { Playtest.NoteFinished(__0); } catch { } } }
[HarmonyPatch(typeof(GameFlowManager), nameof(GameFlowManager.FinishStoryFragmentDuringWar))]
static class PtFinishWar { static void Prefix(StoryFragmentData __0) { try { Playtest.NoteFinished(__0); } catch { } } }
