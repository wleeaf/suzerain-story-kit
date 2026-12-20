// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
namespace SuzerainModdingKit.Utils;

internal static class ArticyIDGenerator
{
    public static string GenerateArticyID(string seed)
    {
        ulong hash = 0x0FFFFFFF00000000UL;
        foreach (char c in seed)
        {
            hash = (hash * 31) + c;
        }

        // Keep it in the safe mod namespace range.
        hash = 0x0FFFFFFF00000000UL | (hash & 0x00000000FFFFFFFFUL);

        return $"0x{hash:X16}";
    }
}
