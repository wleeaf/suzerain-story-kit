// More Decree Slots: the decree panel's limit comes from the game's panel data, which the API has no word for, so this
// mod reaches past the API (see "Past the API" in docs/code.md): a Harmony patch on the game's own panel, written as
// the original MelonLoader mod wrote it. Il2Cpp names the game's types the same way under MelonLoader and the Story Kit.
using HarmonyLib;
using Il2Cpp;

public class MoreDecreeSlots : StoryCode
{
    internal static int Weak, Normal, Strong;
    internal static ModLog Logger;

    public override void Start()
    {
        Weak = Math.Clamp(Settings.Int("weak", 3, "Decrees with weak decree power (1-15)"), 1, 15);
        Normal = Math.Clamp(Settings.Int("normal", 3, "Decrees with normal decree power (1-15)"), 1, 15);
        Strong = Math.Clamp(Settings.Int("strong", 5, "Decrees with strong decree power (1-15)"), 1, 15);
        Logger = Log;
        new Harmony(Mod.Id).PatchAll(typeof(MoreDecreeSlots).Assembly);
        Log.Info($"Decree slots: weak {Weak}, normal {Normal}, strong {Strong}.");
    }

    internal static int Slots() =>
        Vars.Bool("BaseGame.Reform_Law_Decrees_Weaker") ? Weak : Vars.Bool("BaseGame.Reform_Law_Decrees_Stronger") ? Strong : Normal;
}

[HarmonyPatch(typeof(OneTimeDecreesPanel), nameof(OneTimeDecreesPanel.Setup))]
static class DecreePanelSetup
{
    // Inside a Harmony patch the fence can't help: catch here, so a game update that changes the panel only costs the
    // mod its feature.
    static void Prefix(OneTimeDecreesPanelData oneTimeDecreesPanelData)
    {
        try { oneTimeDecreesPanelData.OneTimeDecreesPanelProperties.MaxNumberOfEnactedDecrees = MoreDecreeSlots.Slots(); }
        catch (Exception e) { MoreDecreeSlots.Logger.Error("Decree panel: " + e.Message); }
    }

    static void Postfix(OneTimeDecreesPanel __instance)
    {
        try
        {
            int slots = MoreDecreeSlots.Slots();
            __instance.description.text = $"You can select up to {slots} decrees to enact.";
            MoreDecreeSlots.Logger.Info($"Decree panel: up to {slots} decrees.");
        }
        catch (Exception e) { MoreDecreeSlots.Logger.Error("Decree panel: " + e.Message); }
    }
}
