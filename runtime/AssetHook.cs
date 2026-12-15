using System.Reflection;
using System.Runtime.InteropServices;
using Il2Cpp;
using Il2CppInterop.Runtime;

namespace ModKit.Runtime;

/// <summary>
/// The game's asset loader, hooked natively. Every picture and every unit type the game loads by name goes through
/// <c>AssetLoader.LoadAsset&lt;T&gt;(string path, FileExtension ext)</c>: news panel logos, map place images, portraits,
/// unit pictures and icons, and the unit types a saved war names. It is a generic method, and IL2CPP compiles one body
/// for every reference type T (the shared code gets T's method info as its last argument), so Harmony can't patch it.
/// The hook detours that shared body: a path the kit knows (an image key "mod:&lt;mod&gt;/&lt;name&gt;", or a mod unit
/// type's name) returns the kit's object; anything else goes on to the game's own code unchanged.
/// </summary>
static unsafe class AssetHook
{
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    delegate IntPtr LoadAssetFn(IntPtr path, int ext, IntPtr method);

    static INativeHook<LoadAssetFn> _hook;
    static LoadAssetFn _detour;   // kept alive: native code calls it
    static IntPtr _spriteMethod, _unitMethod, _textureMethod;
    static bool _failedOnce;
    /// <summary>Answers for a path (and the method info of the T asked for); IntPtr.Zero lets the game load it.</summary>
    internal static readonly List<Func<string, IntPtr, IntPtr>> Handlers = new();
    internal static bool Installed => _hook?.IsHooked == true;
    internal static IntPtr SpriteMethod => _spriteMethod;
    internal static IntPtr UnitMethod => _unitMethod;
    internal static IntPtr TextureMethod => _textureMethod;

    static IntPtr MethodInfoFor<T>()
    {
        var store = typeof(AssetLoader).GetNestedType("MethodInfoStoreGeneric_LoadAsset_Public_Static_T_String_FileExtension_0`1", BindingFlags.NonPublic)
            ?? throw new MissingMemberException("AssetLoader.LoadAsset<T>(string, FileExtension) is not in this game version");
        var f = store.MakeGenericType(typeof(T)).GetField("Pointer", BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Public)
            ?? throw new MissingMemberException("the method info of AssetLoader.LoadAsset<T> is not reachable");
        return (IntPtr)f.GetValue(null);
    }

    public static void Install()
    {
        if (Installed) return;
        _spriteMethod = MethodInfoFor<UnityEngine.Sprite>();
        _unitMethod = MethodInfoFor<WarUnitTypeData>();
        try { _textureMethod = MethodInfoFor<UnityEngine.Texture2D>(); } catch { }
        // An il2cpp MethodInfo starts with its method pointer: the shared code for reference types.
        var target = *(IntPtr*)_spriteMethod;
        var other = *(IntPtr*)_unitMethod;
        if (target == IntPtr.Zero) throw new InvalidOperationException("AssetLoader.LoadAsset<Sprite> has no code pointer");
        if (other != target) Plugin.Log.Warning($"Assets: LoadAsset<Sprite> and LoadAsset<WarUnitTypeData> have different code ({target:X} / {other:X}); only pictures are hooked.");
        _detour = Detour;
        _hook = Plugin.Host.CreateNativeHook<LoadAssetFn>(target, Marshal.GetFunctionPointerForDelegate(_detour));
        _hook.Attach();
        Plugin.Log.Msg($"Assets: the game's asset loader is hooked (code at {target:X}).");
    }

    static IntPtr Detour(IntPtr path, int ext, IntPtr method)
    {
        if (path != IntPtr.Zero && Handlers.Count > 0)
        {
            using var _ = Perf.Time("Assets");
            try
            {
                var s = IL2CPP.Il2CppStringToManaged(path);
                if (!string.IsNullOrEmpty(s))
                    foreach (var h in Handlers)
                    {
                        var r = h(s, method);
                        if (r != IntPtr.Zero) return r;
                    }
            }
            catch (Exception e)
            {
                if (!_failedOnce) { _failedOnce = true; Plugin.Log.Error("Assets: a kit asset could not be given to the game: " + e); }
            }
        }
        return _hook.Trampoline(path, ext, method);
    }
}
