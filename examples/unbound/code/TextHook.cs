// Text Hook: each line on screen goes to LunaTranslator's network service, or to the clipboard, or both, for external
// translation and text-to-speech tools. The lines come from Story.LineShown (with the game's variables filled in, as
// the original did with the game's own formatter); the two small patches below only tell apart the lines the game skips
// by itself.
using System.Net.Http;
using System.Threading.Tasks;
using System.Text.RegularExpressions;
using HarmonyLib;
using Il2Cpp;
using UnityEngine;

static class TextHookSender
{
    internal static bool InLine, AutoAdvanced;

    static readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(5) };
    static readonly Regex Tags = new(@"\{[^}]*\}|<[^>]*>", RegexOptions.CultureInvariant);
    static string _last = "";
    static volatile bool _lunaConnected, _lunaFailing;
    static DateTime _lunaRetry = DateTime.MinValue;

    internal static void Start() => Story.LineShown += Send;

    static void Send(Line line)
    {
        // With Skip Read Text on, the game moves past lines the player has read before by itself: they are not sent.
        if (line.Kind == "conversation" && AutoAdvanced) return;
        // Nor while the skip key fast-forwards.
        if (Unbound.FastDialogue && Keys.Held(Unbound.SkipKey)) return;
        if (line.IsPlayer && !Unbound.IncludePlayerLines) return;

        string text = Tags.Replace(line.Text, "").Trim();
        if (text.Length == 0 || text == _last) return;
        _last = text;
        var mode = Unbound.TextHook;
        if (mode is TextHookMode.lunaTranslator or TextHookMode.both) ToLuna(text);
        if (mode is TextHookMode.clipboard or TextHookMode.both)
        {
            try { GUIUtility.systemCopyBuffer = text; }
            catch (Exception e) { Unbound.Fail("Text Hook (clipboard)", e); }
        }
    }

    static void ToLuna(string text)
    {
        if (_lunaFailing && DateTime.UtcNow < _lunaRetry) return;
        string url = $"{Unbound.LunaUrl}/api/textinput?text={Uri.EscapeDataString(text)}";
        _ = Task.Run(async () =>
        {
            try
            {
                (await _http.GetAsync(url)).Dispose();
                if (!_lunaConnected) { _lunaConnected = true; Unbound.Logger.Info($"Text Hook: connected to LunaTranslator at {Unbound.LunaUrl}."); }
                else if (_lunaFailing) Unbound.Logger.Info("Text Hook: LunaTranslator answers again.");
                _lunaFailing = false;
            }
            catch (Exception e)
            {
                if (!_lunaFailing) Unbound.Logger.Warn($"Text Hook: LunaTranslator doesn't answer at {Unbound.LunaUrl} ({e.Message}). Is it running with its network service on? Trying again in 30 s.");
                _lunaFailing = true;
                _lunaRetry = DateTime.UtcNow.AddSeconds(30);
            }
        });
    }
}

// While a conversation line is handled, OnContinue is called only when the game skips that line by itself (Skip Read
// Text); a player pressing Continue reaches OnContinue too, but never from inside a line.
[HarmonyPatch(typeof(ConversationHandler), nameof(ConversationHandler.OnConversationLine))]
static class TextHookLinePatch
{
    // AutoAdvanced is cleared here only, not in the postfix: the Story Kit's own postfix, which fires Story.LineShown,
    // may run before or after this one.
    static void Prefix() { TextHookSender.InLine = true; TextHookSender.AutoAdvanced = false; }
    static void Postfix() => TextHookSender.InLine = false;
}

[HarmonyPatch(typeof(ConversationHandler), nameof(ConversationHandler.OnContinue))]
static class TextHookAutoAdvancePatch
{
    static void Prefix() { if (TextHookSender.InLine) TextHookSender.AutoAdvanced = true; }
}
