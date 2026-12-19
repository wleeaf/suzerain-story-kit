// A line of text at the top right of the screen for a few seconds ("Marked 3 map report(s) as done."). The API has no
// way to show a message, and IMGUI draws only from a MonoBehaviour's OnGUI, so this is the one place the port keeps a
// MonoBehaviour of its own, registered with Il2CppInterop's ClassInjector. If that fails the message goes to the log only.
using Il2CppInterop.Runtime.Injection;
using UnityEngine;

public class UnboundNotice : MonoBehaviour
{
    public UnboundNotice(IntPtr ptr) : base(ptr) { }

    static GUIStyle _style;

    void OnGUI()
    {
        // A Unity callback, outside the kit's fence.
        try
        {
            if (Notice.Text == null || Time.unscaledTime > Notice.Until) return;
            if (_style == null)
            {
                // GUIStyle's copy constructor is stripped from the game, so GUI.skin.box can't be cloned: the default box
                // is drawn, and a label with its own style on top.
                _style = new GUIStyle { fontSize = 14, alignment = TextAnchor.MiddleLeft };
                _style.normal.textColor = Color.white;
            }
            GUI.Box(new Rect(Screen.width - 400, 20, 380, 32), "");
            GUI.Label(new Rect(Screen.width - 392, 20, 364, 32), Notice.Text, _style);
        }
        catch (Exception e) { Unbound.Fail("On-screen message", e); Notice.Text = null; }
    }
}

static class Notice
{
    internal static string Text;
    internal static float Until;
    static bool _ready;

    internal static void Start()
    {
        try
        {
            ClassInjector.RegisterTypeInIl2Cpp<UnboundNotice>();
            var go = new GameObject("UnboundNotice");
            go.AddComponent<UnboundNotice>();
            UnityEngine.Object.DontDestroyOnLoad(go);
            _ready = true;
        }
        catch (Exception e) { Unbound.Logger.Warn($"On-screen messages can't be shown ({e.Message}); they go to the log only."); }
    }

    internal static void Show(string text)
    {
        Unbound.Logger.Info(text);
        if (!_ready) return;
        Text = text;
        Until = Time.unscaledTime + 3f;
    }
}
