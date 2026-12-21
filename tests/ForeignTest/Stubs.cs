// What the BepInEx stand-in's chainloader names from the IL2CPP side, to build it here without the game.
namespace Il2CppInterop.Runtime.InteropTypes
{
    public class Il2CppObjectBase { public T TryCast<T>() where T : Il2CppObjectBase => this as T; }
}

namespace BepInEx.Unity.IL2CPP.Configuration
{
    static class KeyboardShortcut { public static void RegisterConverter() { } }
}
