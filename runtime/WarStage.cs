using HarmonyLib;
using Il2Cpp;
using UnityEngine;
using UnityEngine.AddressableAssets;
using IlList = Il2CppSystem.Collections.Generic;

namespace ModKit.Runtime;

/// <summary>
/// The war table in every story. Only Rizia's scene was built with one: Sordland's and The Neutral Lens's have the war
/// managers of the Managers object (war flow, tiles, battles, objectives), the war panels and the war configuration,
/// but not the three parts Rizia's scene adds: the War object under Environments (the game's War prefab: the token,
/// operation, supply line and naval blockade managers, the game's operations and the war map's container), the war
/// tile raycaster on the main camera, and a War map configuration (the Pales war map). When a story's scene has no war
/// map and a loaded mod builds an operation of its own, the kit adds those three parts as Rizia's scene has them (the
/// prefab from the game's own assets, the raycaster and the map configuration with Rizia's values) and hands them to
/// the Managers object, as the scene starts (before a save or checkpoint is loaded into it and before its maps are set
/// up). Rizia's scene, and a story with no mod war, are left as they are. The map configuration is the one the War
/// prefab's map container names (Rizia's own); one with Rizia's values stands in should it ever be missing.
/// </summary>
static class WarStage
{
    const string WarKey = "Assets/Prefabs/Rizia/War/War.prefab";
    /// <summary>Rizia's MapConfiguration_Rizia_PalesWar, as its scene has it (the Pales war map prefab and its camera
    /// bounds and zoom).</summary>
    const string PalesMapGuid = "b6ae7e7024bc1ee4db871e8242bd8179";
    static readonly Bounds PalesBounds = new(new Vector3(1.87f, 0f, 0.21f), new Vector3(1.1f, 0f, 0.6f));
    const float PalesZoomMin = 0.1f, PalesZoomMax = 0.2f;
    /// <summary>The layer the war tiles are on (Rizia's raycaster's mask).</summary>
    const int TileLayerMask = 8192;

    static GameObject _prefab;
    static MapConfiguration _map;

    /// <summary>True while the scene runs on a war table the kit added (for the probes and the log).</summary>
    public static bool Added { get; private set; }

    static void Log(string s) => Plugin.Log.Msg("War table: " + s);

    /// <summary>Whether the operation's OperationData is in the story (its StoryPacks name it, or name none).</summary>
    static bool InStory(string operation, string pack)
    {
        try
        {
            var d = VeinsRuntimeManager.Entities?.Get("OperationData", operation)?.TryCast<OperationData>();
            if (d == null) return false;
            if (d.StoryPacks == null || d.StoryPacks.Count == 0 || string.IsNullOrEmpty(pack)) return true;
            return d.StoryPacks.Contains(pack);
        }
        catch { return false; }
    }

    /// <summary>As a game scene starts (StartupManager.Initialize, before the save is loaded and the maps are set up).</summary>
    public static void OnSceneStarting()
    {
        Added = false;
        var mgr = Managers.Instance;
        var maps = mgr?.SceneSettings?.mapConfigurations;
        if (mgr == null || maps == null || maps.Count == 0) return;   // the main menu has no maps
        foreach (var m in maps) if (m != null && m.mapType == MapConfiguration.MapType.War) return;   // the scene has its own
        var scene = UnityEngine.SceneManagement.SceneManager.GetActiveScene().name;
        var pack = GameBridge.Instance.Pack;
        var here = Kit.Operations.Values.Where(o => !o.OverGame && InStory(o.Operation, pack)).Select(o => o.Operation).ToList();
        if (here.Count == 0) return;   // no mod war in this story
        if (mgr.WarFlowManager == null || mgr.WarTileManager == null || mgr.WarBattleManager == null || mgr.WarObjectiveManager == null)
        { Plugin.Log.Warning($"War table: the {scene} scene lacks the war managers of the Managers object; a mod war can't be fought in this story."); return; }
        using var timing = Perf.Time("War.stage");

        // The War object, as Rizia's scene has it under Environments.
        if (_prefab == null)
        {
            var h = Addressables.LoadAssetAsync<GameObject>(WarKey);
            _prefab = h.WaitForCompletion();
            if (_prefab == null) { Plugin.Log.Warning($"War table: the game's War prefab ({WarKey}) didn't load; a mod war can't be fought in {scene}."); return; }
        }
        var env = GameObject.Find("Environments");
        var war = UnityEngine.Object.Instantiate(_prefab, env != null ? env.transform : null);
        war.name = "War";
        mgr.warTokenManager = war.GetComponent<WarTokenManager>();
        mgr.warOperationManager = war.GetComponent<WarOperationManager>();
        mgr.warSupplyLineManager = war.GetComponent<WarSupplyLineManager>();
        mgr.warNavalBlockadeManager = war.GetComponent<WarNavalBlockadeManager>();
        // The game's operations are Rizia's: their OperationData is not in this story's database, and the game's own
        // lookup of the phase's operation fails on one without it. They are kept aside as the templates the mods'
        // operations are built on (WarBridge.GameOp), and the scene's list starts empty.
        var game = new IlList.List<WarOperation>();
        foreach (var o in war.GetComponentsInChildren<WarOperation>(true)) game.Add(o);
        foreach (var o in game) if (o?.warOperationData != null) WarBridge.GameOp(game, o.warOperationData.operationNameInDatabase, out _);
        mgr.operations = new IlList.List<WarOperation>();

        // The war tile raycaster on the main camera.
        var cam = Camera.main;
        if (cam != null)
        {
            var r = cam.gameObject.GetComponent<WarTileRaycaster>() ?? cam.gameObject.AddComponent<WarTileRaycaster>();
            r.warConfiguration = mgr.WarFlowManager.warConfiguration;
            r.mainCamera = cam;
            { LayerMask lm = TileLayerMask; r.raycastLayerMask = lm; }
            mgr.warTileRaycaster = r;
        }

        // The war map: the War object holds its map container (the Pales war map, loaded when the war opens), which
        // names Rizia's War map configuration. The scene's maps get both, as Rizia's has them.
        var container = war.GetComponentInChildren<MapContainer>(true);
        if (container == null) { Plugin.Log.Warning($"War table: the game's War object has no map container; a mod war can't be fought in {scene}."); UnityEngine.Object.Destroy(war); return; }
        var map = container.mapConfiguration;
        if (map == null || map.mapType != MapConfiguration.MapType.War)
        {
            if (_map == null)
            {
                _map = ScriptableObject.CreateInstance<MapConfiguration>();
                _map.name = "MapConfiguration_ModKit_PalesWar";
                _map.hideFlags = HideFlags.DontUnloadUnusedAsset;
                _map.mapType = MapConfiguration.MapType.War;
                _map.mapAssetReference = new AssetReference(PalesMapGuid);
                _map.bounds = PalesBounds;
                _map.zoomMin = PalesZoomMin;
                _map.zoomMax = PalesZoomMax;
            }
            container.mapConfiguration = map = _map;
        }
        maps.Add(map);
        mgr.mapContainers?.Add(container);
        Added = true;
        Log($"added to the {scene} scene for {string.Join(", ", here)}: the game's War object ({game.Count} template operations), the war tile raycaster{(cam == null ? " (no main camera!)" : "")} and the Pales war map ({map.name}).");
    }
}

[HarmonyPatch(typeof(StartupManager), nameof(StartupManager.Initialize))]
static class WarStageAtStart
{
    static void Prefix() { try { WarStage.OnSceneStarting(); } catch (Exception e) { Plugin.Log.Error("War table: " + e); } }
}
