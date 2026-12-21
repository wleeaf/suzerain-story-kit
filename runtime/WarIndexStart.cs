using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Il2Cpp;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using UnityEngine;
using UnityEngine.AddressableAssets;
using UnityEngine.ResourceManagement.AsyncOperations;

namespace ModKit.Runtime;

/// <summary>
/// The war index (StoryMods/war-index.json) written at the game's start, so a new player has the Pales war map in the
/// editor without playing to the first war. Before, only <see cref="WarBridge.WriteIndex"/> wrote it, when a war table
/// opened. At every start, once the mods have loaded, the file is checked: when it is missing, or was made by another
/// game version, runtime or index format, it is made again from the game's own assets, the way tools/war-index.py
/// reads them from the asset bundles: the Pales war map prefab (its tiles, their places, terrain and neighbours), the
/// war prefab (the game's operations), the war settings they bring with them, the unit types and objectives of the
/// game's War folders, and each tile's mask texture for its outline. The assets are loaded through Addressables and
/// only read: nothing is put in the scene and no game state is touched; they are released when done. The loads are
/// asynchronous; the main thread reads back the tiles' masks a few tiles a frame, and the outlines are traced and the
/// file written on a worker thread. Its "source" is "assets". A war table that opens later still writes the file once
/// more from the running game ("source": "game"), with the tiles' defences as that war set them up.
/// </summary>
static class WarIndexStart
{
    const string MapKey = "Assets/Prefabs/Maps/Map_Rizia_PalesWar.prefab";
    const string WarKey = "Assets/Prefabs/Rizia/War/War.prefab";
    const string UnitDir = "Assets/Addressable Assets/War/Unit Types/";
    const string ObjectiveDir = "Assets/Addressable Assets/War/Objectives/";
    /// <summary>Main-thread time a frame for reading back tile masks (about 5 ms a tile): at least one tile a frame.</summary>
    const double MaskBudgetMs = 8;

    enum State { Idle, Waiting, Loading, Textures, Masks, Tracing, Writing, Done }
    static State _state;
    static float _since;
    static string _stamp;
    static System.Diagnostics.Stopwatch _clock;
    static double _mainMs, _worstMs;
    static string _worstStep;
    static AsyncOperationHandle<UnityEngine.Object> _map, _war;
    static readonly List<AsyncOperationHandle<UnityEngine.Object>> _assets = new();
    static readonly List<(WarTile tile, AsyncOperationHandle<Texture2D> h)> _textures = new();
    static readonly List<(string name, byte[] alpha, int w, int h, (double x, double y, double w, double h) at)> _masks = new();
    static int _next;
    static Task _write, _tracing;
    static System.Collections.Concurrent.ConcurrentDictionary<string, JsonArray> _shapes;

    /// <summary>After the mods load: the file is made again when it is missing or stale.</summary>
    public static void Start()
    {
        if (_state != State.Idle || Playtest.Bare) return;
        _stamp = $"{Application.version}|runtime {Plugin.Version}|war-index {WarIndex.Format}";
        var path = Path.Combine(Plugin.ModsDir, WarIndex.FileName);
        try
        {
            if (File.Exists(path) && JsonNode.Parse(File.ReadAllText(path)) is JsonObject old && old["stamp"]?.GetValue<string>() == _stamp
                && old["map"]?["tiles"] is JsonArray t && t.Count > 0)
            {
                Plugin.Log.Msg($"War index: up to date ({old["source"]?.GetValue<string>()}, {t.Count} tiles).");
                _state = State.Done; return;
            }
        }
        catch { }
        _state = State.Waiting;
        _since = Time.realtimeSinceStartup;
    }

    public static void Update()
    {
        if (_state is State.Idle or State.Done) return;
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var step = _state;
        try { Step(); }
        catch (Exception e) { Plugin.Log.Warning("War index at start: " + e.Message + "; it is written when a war map first opens instead."); Finish(); }
        _mainMs += sw.Elapsed.TotalMilliseconds;
        if (sw.Elapsed.TotalMilliseconds > _worstMs) { _worstMs = sw.Elapsed.TotalMilliseconds; _worstStep = step.ToString(); }
    }

    static void Step()
    {
        switch (_state)
        {
            case State.Waiting:
                // a moment after the menu is up, so the game's own start-up loads go first
                if (Time.realtimeSinceStartup - _since < 2) return;
                _clock = System.Diagnostics.Stopwatch.StartNew();
                _map = Addressables.LoadAssetAsync<UnityEngine.Object>(MapKey);
                _war = Addressables.LoadAssetAsync<UnityEngine.Object>(WarKey);
                foreach (var key in Keys().Where(k => (k.StartsWith(UnitDir, StringComparison.Ordinal) || k.StartsWith(ObjectiveDir, StringComparison.Ordinal))
                                                      && k.EndsWith(".asset", StringComparison.Ordinal)).Distinct().OrderBy(k => k, StringComparer.Ordinal))
                    _assets.Add(Addressables.LoadAssetAsync<UnityEngine.Object>(key));
                _state = State.Loading;
                return;
            case State.Loading:
                if (!_map.IsDone || !_war.IsDone || _assets.Any(h => !h.IsDone)) return;
                var map = _map.Result?.TryCast<GameObject>() ?? throw new InvalidOperationException($"the war map ({MapKey}) did not load: {_map.Status}");
                foreach (var t in map.GetComponentsInChildren<WarTile>(true))
                {
                    var vt = t.GetComponent<VeinsTextures>();
                    string key = null;
                    var slots = vt?.slots;
                    if (slots != null) for (int i = 0; i < slots.Count; i++) if (slots[i]?.property == "_Tile_Texture") key = slots[i].key;
                    if (key != null) _textures.Add((t, Addressables.LoadAssetAsync<Texture2D>(AssetLoader.GetAddress(key, FileExtension.PNG))));
                }
                _state = State.Textures;
                return;
            case State.Textures:
                if (_textures.Any(x => !x.h.IsDone)) return;
                _state = State.Masks;
                return;
            case State.Masks:
                var budget = System.Diagnostics.Stopwatch.StartNew();
                for (int n = 0; _next < _textures.Count && (n == 0 || budget.Elapsed.TotalMilliseconds < MaskBudgetMs); n++, _next++)
                {
                    var (tile, h) = _textures[_next];
                    int tw = 0, th = 0;
                    var a = h.Status == AsyncOperationStatus.Succeeded ? WarBridge.MaskAlpha(h.Result, out tw, out th) : null;
                    if (a != null) _masks.Add((WarBridge.TileName(tile), a, tw, th, WarBridge.PlaceOf(tile)));
                    Addressables.Release(h);
                }
                if (_next < _textures.Count) return;
                // The outlines are traced on worker threads while the game goes on.
                var masks = _masks.ToList();
                _shapes = new(StringComparer.Ordinal);
                var shapes = _shapes;
                _tracing = Task.Run(() => Parallel.ForEach(masks, new ParallelOptions { MaxDegreeOfParallelism = 2 },
                    m => shapes[m.name] = WarBridge.ShapeFromAlpha(m.alpha, m.w, m.h, m.at.x, m.at.y, m.at.w, m.at.h)));
                _state = State.Tracing;
                return;
            case State.Tracing:
                if (!_tracing.IsCompleted) return;
                if (_tracing.Exception != null) throw _tracing.Exception.GetBaseException();
                Compose();
                return;
            case State.Writing:
                if (!_write.IsCompleted) return;
                if (_write.Exception != null) throw _write.Exception.GetBaseException();
                Finish();
                return;
        }
    }

    static void Compose()
    {
        var mapGo = _map.Result.TryCast<GameObject>();
        var warGo = _war.Result?.TryCast<GameObject>();
        var tiles = mapGo.GetComponentsInChildren<WarTile>(true).ToList();
        var ops = new List<WarOperationData>();
        if (warGo != null) foreach (var o in warGo.GetComponentsInChildren<WarOperation>(true)) if (o?.warOperationData != null) ops.Add(o.warOperationData);
        // The war settings come in with the war prefab; the game keeps one (two copies of it may be loaded).
        var cfg = Resources.FindObjectsOfTypeAll<WarConfiguration>().FirstOrDefault(c => c != null);
        var units = WarBridge.UnitTypesOf(cfg, ops);
        var objectives = new List<WarObjectiveData>();
        foreach (var h in _assets)
        {
            var o = h.Status == AsyncOperationStatus.Succeeded ? h.Result : null;
            if (o?.TryCast<WarUnitTypeData>() is WarUnitTypeData u) units.TryAdd(u.name, u);
            else if (o?.TryCast<WarObjectiveData>() is WarObjectiveData ob) objectives.Add(ob);
        }
        var unitList = units.Values.Where(u => !Kit.UnitTypes.ContainsKey(u.name)).ToList();
        int expected = tiles.Count;
        var shapes = _shapes;
        var doc = WarBridge.Compose(_stamp, "assets", tiles, _ => null, null, unitList, objectives, ops, cfg, null,
            new Dictionary<string, JsonArray>(shapes, StringComparer.Ordinal));
        int withShapes = shapes.Count;
        var path = Path.Combine(Plugin.ModsDir, WarIndex.FileName);
        double mainMs = _mainMs, worstMs = _worstMs; var worstStep = _worstStep;
        // What the log says of the game's objects is worked out here: the worker thread must not touch them.
        int operations = ops.Select(o => o.operationNameInDatabase).Distinct().Count(), unitCount = unitList.Count, objectiveCount = objectives.Count;
        var settings = cfg != null ? "found" : "MISSING";
        long loadMs = _clock.ElapsedMilliseconds;
        _write = Task.Run(() =>
        {
            Files.WriteAtomic(path, doc.ToJsonString(Files.Json));
            Plugin.Log.Msg($"War index written at start from the game's assets: {expected} tiles ({withShapes} with outlines), {unitCount} unit types, "
                + $"{objectiveCount} objectives, {operations} operations, settings {settings}; "
                + $"{loadMs} ms from the first load, {mainMs:0} ms of it on the main thread over several frames (the longest {worstMs:0} ms, {worstStep}): {path}");
        });
        _state = State.Writing;
    }

    static void Finish()
    {
        // (the ones before _next were released as their masks were read)
        for (int i = _next; i < _textures.Count; i++) if (_textures[i].h.IsValid()) Addressables.Release(_textures[i].h);
        foreach (var h in _assets) if (h.IsValid()) Addressables.Release(h);
        if (_map.IsValid()) Addressables.Release(_map);
        if (_war.IsValid()) Addressables.Release(_war);
        _textures.Clear(); _assets.Clear(); _masks.Clear();
        _state = State.Done;
    }

    /// <summary>The string keys of the game's Addressables catalog.</summary>
    static List<string> Keys()
    {
        var keys = new List<string>();
        var infos = Addressables.Instance?.m_ResourceLocators;
        if (infos == null) return keys;
        for (int i = 0; i < infos.Count; i++)
        {
            var kc = infos[i]?.Locator?.Keys?.TryCast<Il2CppSystem.Collections.Generic.Dictionary<Il2CppSystem.Object, uint>.KeyCollection>();
            if (kc == null) continue;
            var arr = new Il2CppReferenceArray<Il2CppSystem.Object>(kc.Count);
            kc.CopyTo(arr, 0);
            foreach (var k in arr) if (k != null) keys.Add(k.ToString());
        }
        return keys;
    }
}
