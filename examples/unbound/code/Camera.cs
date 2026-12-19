// The map camera: edge panning that stops when the mouse is on another monitor (or off), dragging with the middle
// mouse button, and zooming out further.
using System.Runtime.InteropServices;
using HarmonyLib;
using Il2Cpp;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.Controls;

[HarmonyPatch(typeof(MapScroller), nameof(MapScroller.LateUpdate))]
static class CameraEdgePanPatch
{
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
    [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr hWnd, ref Point p);
    [DllImport("user32.dll")] static extern IntPtr GetActiveWindow();
    [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }

    // Each map's scroller with the edge width it came with (-1 switches edge panning off).
    static readonly Dictionary<IntPtr, float> _border = new();

    static void Prefix(MapScroller __instance)
    {
        try
        {
            if (!_border.TryGetValue(__instance.Pointer, out float border)) _border[__instance.Pointer] = border = __instance.screenBorderPercentage;
            __instance.screenBorderPercentage = Unbound.EdgePan == MapPanMode.disabled || OutOfWindow() ? -1f : border;
        }
        catch (Exception e) { Unbound.Fail("Fix Camera Edge Pan", e); }
    }

    static bool OutOfWindow()
    {
        // Not the active window (Alt-Tab). The real focus: with Run In Background the game is told it always has it.
        if (!Background.RealFocus()) return true;
        // On Windows (and Proton) the cursor can be on a second monitor without a click; Unity clamps the position it
        // reports to the window's edge, so ask Windows.
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows) || !GetCursorPos(out var p)) return false;
        ScreenToClient(GetActiveWindow(), ref p);
        return p.X < 0 || p.Y < 0 || p.X > Screen.width || p.Y > Screen.height;
    }
}

// The game drags the map with the right mouse button. Every Input System button check goes through ButtonControl, so
// when the game asks about the right button, the middle one answers too.
static class MiddleMouse
{
    internal static IntPtr Right;
    internal static ButtonControl Middle;

    // Mouse.current makes a new wrapper on every call; the buttons are looked up once a frame and compared by pointer,
    // as the patched getters run for every key and button the game reads.
    internal static void Update()
    {
        var mouse = Mouse.current;
        Right = mouse?.rightButton?.Pointer ?? IntPtr.Zero;
        Middle = mouse?.middleButton;
    }
}

[HarmonyPatch(typeof(ButtonControl), nameof(ButtonControl.isPressed), MethodType.Getter)]
static class DotaCameraPressedPatch
{
    static bool Prefix(ButtonControl __instance, ref bool __result)
    {
        try
        {
            if (MiddleMouse.Right == IntPtr.Zero || __instance.Pointer != MiddleMouse.Right || MiddleMouse.Middle == null || !MiddleMouse.Middle.isPressed) return true;
            __result = true;
            return false;
        }
        catch (Exception e) { Unbound.Fail("Dota Camera", e); return true; }
    }
}

// The game reads both, so both answer.
[HarmonyPatch(typeof(ButtonControl), nameof(ButtonControl.wasPressedThisFrame), MethodType.Getter)]
static class DotaCameraPressedThisFramePatch
{
    static bool Prefix(ButtonControl __instance, ref bool __result)
    {
        try
        {
            if (MiddleMouse.Right == IntPtr.Zero || __instance.Pointer != MiddleMouse.Right || MiddleMouse.Middle == null || !MiddleMouse.Middle.wasPressedThisFrame) return true;
            __result = true;
            return false;
        }
        catch (Exception e) { Unbound.Fail("Dota Camera", e); return true; }
    }
}

// CameraManager.SetZoomLevels(zoomMin, zoomMax) runs once per map (the base map, the world map, a war map) with that
// map's zoom limits; a larger zoomMax lets the camera go further out on every map.
[HarmonyPatch(typeof(CameraManager), nameof(CameraManager.SetZoomLevels))]
static class CameraZoomOutPatch
{
    static void Prefix(ref float zoomMax)
    {
        try
        {
            float was = zoomMax;
            zoomMax *= Unbound.ZoomOutMultiplier;
            Unbound.Logger.Info($"Wide Angle Lens: zoom out to {zoomMax:0.##} (the map's own {was:0.##}).");
        }
        catch (Exception e) { Unbound.Fail("Wide Angle Lens", e); }
    }
}
