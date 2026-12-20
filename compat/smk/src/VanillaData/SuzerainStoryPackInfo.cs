// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
using SuzerainModdingKit.StoryPack;

namespace SuzerainModdingKit.VanillaData;

/// <summary>
/// Static class containing <c cref="StoryPackInfo">StoryPackInfo</c> objects representing the
/// story packs in vanilla Suzerain.
/// </summary>
public static class SuzerainStoryPackInfo
{
    public const string SordlandStoryPackName = "StoryPack_Main";
    public static readonly StoryPackInfo Sordland = new(SordlandStoryPackName);
    public const string RiziaStoryPackName = "StoryPack_Rizia";
    public static readonly StoryPackInfo Rizia = new(RiziaStoryPackName);
}
