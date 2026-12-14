#if MELON
using MelonLoader;
using MelonLoader.Utils;

[assembly: MelonInfo(typeof(ModKit.Runtime.MelonEntry), "ModKit Runtime", ModKit.Runtime.Plugin.Version, "Wleeaf", null)]
[assembly: MelonGame("Torpor Games", "Suzerain")]
// The patches are applied one by one in Plugin.Initialize: a game update that breaks one (the playtest's, say) must
// not take the database merge down with it, and the playtest patches are only applied when a playtest is armed.
[assembly: HarmonyDontPatchAll]

namespace ModKit.Runtime;

/// <summary>ModKit as a MelonLoader mod: forwards MelonLoader's callbacks to <see cref="Plugin"/>.</summary>
public sealed class MelonEntry : MelonMod
{
    public override void OnInitializeMelon() => Plugin.Initialize(new MelonKitHost(this));
    public override void OnLateInitializeMelon() => Plugin.LateInitialize();
    public override void OnUpdate() => Plugin.Update();
}

sealed class MelonKitHost : IKitHost
{
    readonly MelonMod _mod;
    public MelonKitHost(MelonMod mod)
    {
        _mod = mod;
        Log = new MelonKitLog(mod.LoggerInstance);
    }

    public string Name => "MelonLoader " + typeof(MelonMod).Assembly.GetName().Version?.ToString(3);
    public IKitLog Log { get; }
    public string GameRoot => MelonEnvironment.GameRootDirectory;
    public HarmonyLib.Harmony Harmony => _mod.HarmonyInstance;
    public INativeHook<T> CreateNativeHook<T>(IntPtr target, IntPtr detour) where T : Delegate => new MelonKitHook<T>(target, detour);

    sealed class MelonKitLog : IKitLog
    {
        readonly MelonLogger.Instance _log;
        public MelonKitLog(MelonLogger.Instance log) => _log = log;
        public void Msg(string message) => _log.Msg(message);
        public void Warning(string message) => _log.Warning(message);
        public void Error(string message) => _log.Error(message);
    }

    sealed class MelonKitHook<T> : INativeHook<T> where T : Delegate
    {
        readonly MelonLoader.NativeUtils.NativeHook<T> _hook;
        public MelonKitHook(IntPtr target, IntPtr detour) => _hook = new MelonLoader.NativeUtils.NativeHook<T>(target, detour);
        public bool IsHooked => _hook.IsHooked;
        public T Trampoline => _hook.Trampoline;
        public void Attach() => _hook.Attach();
    }
}
#endif
