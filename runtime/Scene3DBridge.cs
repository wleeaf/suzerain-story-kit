using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// 3D scenes in conversations. A conversation's FlowRoll step (a kind the game has and never uses) holds it until it is
/// answered: when it names a 3D scene (<see cref="Scene3DKit.RollType"/>), the scene is played here, the word it ends
/// with goes into its variable, and the step is answered. A scene that can't be shown answers "no", which is the step's
/// second output, so a conversation is never left hanging. When the conversation is gone (a save loaded, the main menu),
/// the scene goes with it.
/// </summary>
static class Scene3DBridge
{
    static Scene3DStage _stage;
    static string _asked, _playing;
    static ConversationPanel _panel;
    public static Scene3DStage Stage => _stage;

    /// <summary>The conversation reached a step that waits.</summary>
    public static void Asked(string rollType, string name) { if (rollType == Scene3DKit.RollType) _asked = name ?? ""; }

    public static void Update()
    {
        if (_asked == null && _stage == null) return;
        // The panel goes with the game's scene: when a save or a checkpoint loads, or the main menu opens.
        if (_panel == null && _stage == null) _panel = UnityEngine.Object.FindObjectOfType<ConversationPanel>(true);
        bool waits; try { waits = VeinsRuntimeManager.IsWaitingForRoll && _panel != null; } catch { waits = false; }
        if (_stage != null && !waits) { Leave("the conversation is gone"); return; }
        try
        {
            if (_asked != null && _stage == null)
            {
                var name = _playing = _asked; _asked = null; if (!waits) { Plugin.Log.Warning($"3D scenes: \"{name}\" was asked for, but no conversation waits for it."); return; }
                if (!Kit.Scenes3D.TryGetValue(name, out var spec)) { Plugin.Log.Warning($"3D scenes: a conversation asks for \"{name}\", which no loaded mod has; it goes on without it."); Answer(false); return; }
                _stage = new Scene3DStage(spec, word => { _stage = null; if (spec.Result != null) Set(spec.Name, spec.Result, word); Plugin.Log.Msg($"3D scene {spec.Name}: ended with \"{word}\"."); Answer(true); });
            }
            _stage?.Update();
        }
        catch (Exception e)
        {
            var name = _stage?.Name ?? _playing;
            Plugin.Log.Error($"3D scene {name}: {e.GetBaseException().Message}; the conversation goes on without it.\n{e.GetBaseException().StackTrace}");
            try { _stage?.Remove(); } catch { }
            _stage = null; Answer(false);
        }
    }

    /// <summary>Straight into the game: the API's own Vars also wants a mod with code to be running.</summary>
    public static void Set(string scene, string name, object value)
    {
        if (!GameBridge.Instance.IsDeclared(name)) Plugin.Log.Warning($"3D scene {scene}: the variable {name} is not declared (add it under data/_Variables.json), so saves won't keep it");
        GameBridge.Instance.SetVar(name, value);
    }

    /// <summary>The conversation went away under the scene: it goes at once, and nothing is answered.</summary>
    public static void Leave(string why) { _asked = null; if (_stage == null) return; var s = _stage; _stage = null; s.Remove(); Plugin.Log.Msg($"3D scene {s.Name}: {why}; closed."); }

    static void Answer(bool shown) => VeinsRuntimeManager.SubmitRollResult(shown);
}

[HarmonyPatch(typeof(FlowRunner), nameof(FlowRunner.ProcessRollNode))]
static class Scene3DOnRoll
{
    static void Postfix(FlowRollData roll)
    {
        try { Scene3DBridge.Asked(roll?.RollType, roll?.DisplayName); } catch (Exception e) { Plugin.Log.Error("3D scenes: " + e.Message); }
    }
}

/// <summary>Every load of the game (a save, the last checkpoint, the main menu) goes through here first.</summary>
[HarmonyPatch]
static class Scene3DOnLeave
{
    static IEnumerable<System.Reflection.MethodBase> TargetMethods() => typeof(GameManager).GetMethods().Where(m => m.Name == nameof(GameManager.LoadScene) && m.DeclaringType == typeof(GameManager));
    static void Prefix() { try { Scene3DBridge.Leave("the game loads"); } catch (Exception e) { Plugin.Log.Error("3D scenes: " + e.Message); } }
}
