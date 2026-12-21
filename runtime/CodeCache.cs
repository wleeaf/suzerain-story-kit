using System.Text.RegularExpressions;

namespace ModKit.Runtime;

/// <summary>The files in StoryMods/.code (compiled code) and StoryMods/.code/foreign (retargeted DLLs):
/// <c>&lt;name&gt;.&lt;16 hex digits&gt;.dll</c>, with a <c>.info</c> next to it.</summary>
static class CodeCache
{
    /// <summary>Deletes the other builds of <paramref name="name"/>, keeping the one whose files start with
    /// <paramref name="keep"/> (<c>name.hash</c>). Another mod whose name goes on after this one's (<c>a</c> and
    /// <c>a.b</c>, <c>MyMod</c> and <c>MyMod.Core</c>) keeps its files.</summary>
    public static void DropOthers(string dir, string name, string keep)
    {
        var mine = new Regex("^" + Regex.Escape(name) + @"\.[0-9a-f]{16}\.(dll|dll\.info|info)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        foreach (var f in Directory.GetFiles(dir, "*"))
        {
            var file = Path.GetFileName(f);
            if (!mine.IsMatch(file) || file.StartsWith(keep + ".", StringComparison.OrdinalIgnoreCase)) continue;
            try { File.Delete(f); } catch { }
        }
    }
}
