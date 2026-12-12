// Merges a mod's data files into a folder of game database files (as extracted from the game) and writes the
// results, so the merge can be checked without launching the game.
// Usage: MergeTest <game json dir> <mod dir> <out dir>
using System.Text.Json;
using ModKit.Runtime;

var (gameDir, modDir, outDir) = (args[0], args[1], args[2]);
Directory.CreateDirectory(outDir);
int failures = 0;
foreach (var path in Directory.GetFiles(Path.Combine(modDir, "data"), "*.json").OrderBy(p => p))
{
    var file = Path.GetFileNameWithoutExtension(path);
    var gamePath = Path.Combine(gameDir, file + ".json");
    if (!File.Exists(gamePath)) { Console.WriteLine($"{file}: no game file"); failures++; continue; }
    var rec = new MergeRecord { ModId = Path.GetFileName(modDir), File = file };
    var sw = System.Diagnostics.Stopwatch.StartNew();
    var doc = JsonDocument.Parse(File.ReadAllText(path));
    var merged = JsonMerge.Merge(File.ReadAllText(gamePath), doc.RootElement, rec);
    File.WriteAllText(Path.Combine(outDir, file + ".json"), merged);
    Console.WriteLine($"{rec}  ({sw.ElapsedMilliseconds} ms)");
}
return failures;
