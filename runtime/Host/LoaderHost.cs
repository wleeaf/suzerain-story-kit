using KitLoader;

[assembly: KitMod(typeof(ModKit.Runtime.LoaderEntry), "ModKit Runtime", ModKit.Runtime.Plugin.Version, "Wleeaf")]

namespace ModKit.Runtime;

/// <summary>ModKit as a KitLoader mod: forwards KitLoader's callbacks to <see cref="Plugin"/>.</summary>
public sealed class LoaderEntry : KitMod
{
    public override void OnInitialize() => Plugin.Initialize(new LoaderKitHost(this));
    public override void OnLateInitialize() => Plugin.LateInitialize();
    public override void OnUpdate() => Plugin.Update();
    public override void OnQuit() => Plugin.Quit();
}

sealed class LoaderKitHost : IKitHost
{
    readonly KitMod _mod;
    public LoaderKitHost(KitMod mod)
    {
        _mod = mod;
        Log = new LoaderKitLog(mod.Log);
    }

    public string Name => "KitLoader " + KitLoader.Loader.Version.ToString(3);
    public IKitLog Log { get; }
    public IKitLog CreateLog(string name) => new LoaderKitLog(KitLoader.Loader.CreateLog(name));
    public string GameRoot => KitLoader.Loader.GameRoot;
    public HarmonyLib.Harmony Harmony => _mod.Harmony;
    public INativeHook<T> CreateNativeHook<T>(IntPtr target, IntPtr detour) where T : Delegate => new LoaderKitHook<T>(target, detour);

    sealed class LoaderKitLog : IKitLog
    {
        readonly IModLog _log;
        public LoaderKitLog(IModLog log) => _log = log;
        public void Msg(string message) => _log.Msg(message);
        public void Warning(string message) => _log.Warning(message);
        public void Error(string message) => _log.Error(message);
    }

    sealed class LoaderKitHook<T> : INativeHook<T> where T : Delegate
    {
        readonly NativeHook<T> _hook;
        public LoaderKitHook(IntPtr target, IntPtr detour) => _hook = new NativeHook<T>(target, detour);
        public bool IsHooked => _hook.IsHooked;
        public T Trampoline => _hook.Trampoline;
        public void Attach() => _hook.Attach();
    }
}
