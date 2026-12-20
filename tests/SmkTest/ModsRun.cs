using System.Reflection;
using ModKit.Runtime;
using SuzerainModdingKit.StoryFragments.Conversation;

/// <summary>
/// SMK mods without the game: each mod's OnInitializeMelon runs against the facade (MelonLoader is a test stub), then
/// what they registered is compiled and merged into the game's extracted JSON as the runtime does at the start, and every
/// record and conversation edit is listed with whether it applied. The game's JSON and the mods are passed by path.
/// </summary>
static class ModsRun
{
    public static int Run(string gameJson, IEnumerable<string> dlls, string outDir)
    {
        var mods = new List<Assembly>();
        var names = new Dictionary<Assembly, (string id, string name)>();
        foreach (var path in dlls)
        {
            var a = Assembly.LoadFrom(path);
            var info = a.GetCustomAttributes().FirstOrDefault(x => x.GetType().Name == "MelonInfoAttribute") as MelonLoader.MelonInfoAttribute;
            names[a] = (a.GetName().Name, info?.Name ?? a.GetName().Name);
            mods.Add(a);
            if (info == null) { Console.WriteLine($"{Path.GetFileName(path)}: no MelonInfo"); continue; }
            var melon = (MelonLoader.MelonBase)Activator.CreateInstance(info.SystemType, true);
            try { melon.OnInitializeMelon(); Console.WriteLine($"{info.Name} {info.Version}: initialised"); }
            catch (Exception e) { Console.WriteLine($"{info.Name}: OnInitializeMelon failed: {e}"); }
        }
        SmkCompile.Harvest(mods, Console.WriteLine);
        ConversationRegistry.CloseRegistration();

        var db = new FolderDb(gameJson);
        var compiled = SmkCompile.Compile(db, a => names.TryGetValue(a, out var n) ? n : (a.GetName().Name, a.GetName().Name), Console.WriteLine);
        int refused = 0;
        foreach (var c in compiled)
        {
            foreach (var n in c.Notes.Distinct()) Console.WriteLine($"  note {c.MelonId}: {n}");
            foreach (var r in c.Refused) { refused++; Console.WriteLine($"  REFUSED {c.MelonId}: {r}"); }
        }
        var storyMods = Path.Combine(outDir, "StoryMods");
        var smods = SmkCompile.Write(compiled, storyMods);
        var recs = DatabaseMerger.Apply(db, smods, s => { }, s => Console.WriteLine("  merge: " + s));
        int notPlaced = 0;
        foreach (var r in recs)
        {
            if (r.Error != null) { notPlaced++; Console.WriteLine($"  ERROR {r.ModId} {r.File}: {r.Error}"); }
            foreach (var a in r.Added) Console.WriteLine($"  {r.ModId} {r.File}: added {a}");
            foreach (var p in r.Placed) Console.WriteLine($"  {r.ModId} applied: {p}");
            foreach (var p in r.NotPlaced) { notPlaced++; Console.WriteLine($"  {r.ModId} NOT APPLIED: {p}"); }
            foreach (var p in r.Problems) Console.WriteLine($"  {r.ModId} {r.File}: problem: {p}");
        }
        foreach (var (file, text) in db.Changed) File.WriteAllText(Path.Combine(outDir, file + ".json"), text);
        Console.WriteLine($"{compiled.Sum(c => c.Edits)} edit(s), {notPlaced} not applied, {refused} refused; merged files in {outDir}");
        return notPlaced + refused;
    }
}

sealed class FolderDb : IDatabaseTexts
{
    readonly string _dir;
    readonly Dictionary<string, string> _texts = new(StringComparer.Ordinal);
    public readonly Dictionary<string, string> Changed = new(StringComparer.Ordinal);
    public FolderDb(string dir) => _dir = dir;
    public IEnumerable<string> Names => Directory.GetFiles(_dir, "*.json").Select(Path.GetFileNameWithoutExtension);
    public bool Has(string file) => _texts.ContainsKey(file) || File.Exists(Path.Combine(_dir, file + ".json"));
    public string Get(string file) => _texts.TryGetValue(file, out var t) ? t : _texts[file] = File.ReadAllText(Path.Combine(_dir, file + ".json"));
    public void Set(string file, string json) { _texts[file] = json; Changed[file] = json; }
}
