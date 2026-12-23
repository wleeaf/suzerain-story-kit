using System.Numerics;
using System.Reflection;
using ModKit.Runtime;

// SceneTest <scene.glb> <scene name> [most mm]: plays the scene with the mod's own code and lists how deep arms, and what
// they carry, went into solid things. Drive.cs (the mod's, -p:Drive=...) says what is solid and plays the player's part.
//   dotnet build -c Release -o <out> -p:Mod=<the mod's folder> -p:Drive=<its Drive.cs>
//   dotnet <out>/CodeTest.dll <the mod's folder>/scenes/<file>.glb <scene name> 4
// TELL=1 also lists what is said and heard, SNAP=<folder> writes the worst moments as .obj files.
var glb = Glb.Read(File.ReadAllBytes(args[0])); var stage = new Stage(glb); double most = args.Length > 2 ? double.Parse(args[2]) : 4;
var game = new FakeGame(); KitCore.Game = game; KitCore.RuntimeError = e => { Console.WriteLine("ERROR " + e); Environment.ExitCode = 1; }; Drive.Before(game.Vars);
var log = new ModLog((l, s) => { if (l == 2 || Environment.GetEnvironmentVariable("VERBOSE") == "1") Console.WriteLine($"{l} {s}"); if (l == 2) Environment.ExitCode = 1; });
var owner = new Owner(new ModInfo("test", "Test", "1", AppContext.BaseDirectory), log); KitCore.Owners[typeof(Drive).Assembly] = owner; MainThread.Attach(null);
var code = (StoryCode)Activator.CreateInstance(typeof(Drive).Assembly.GetTypes().First(t => typeof(StoryCode).IsAssignableFrom(t) && !t.IsAbstract)); typeof(StoryCode).GetProperty("Log").SetValue(code, log); KitCore.Guard(owner, "Start", code.Start, true);
var worst = new Dictionary<string, (double mm, double at, string doing, int frames)>(); var tell = Environment.GetEnvironmentVariable("TELL") == "1"; stage.Told = s => { if (tell) Console.WriteLine($"  {stage.Now,6:0.0}  {s}"); }; stage.Lasts = Drive.Lasts;
var scene = Scenes.Open(stage, args[1]); var snaps = Environment.GetEnvironmentVariable("SNAP"); var snap = new Dictionary<string, List<(string, Vector3[], int[])>>(); var rounds = new Dictionary<Glb.Model, Round>(); int step = 0; var bent = new Dictionary<string, (double b, double at, string doing)>(); var began = DateTime.UtcNow;
var film = (Environment.GetEnvironmentVariable("FILM") ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries) is [var f0, var f1, var fs] ? Enumerable.Range(0, 200).Select(i => double.Parse(f0) + i * double.Parse(fs)).TakeWhile(t => t <= double.Parse(f1)).ToList() : new();
while (stage.Open && stage.Now < Drive.Seconds)
{
    MainThread.Pump(); if (Drive.Busy(code)) { Thread.Sleep(1); continue; }
    if (snaps != null && film.Count > 0 && stage.Now >= film[0]) { Directory.CreateDirectory(snaps); Write(Path.Combine(snaps, FormattableString.Invariant($"film-{film[0]:000.00}.obj")), Film()); film.RemoveAt(0); }
    stage.Step(1 / 60.0); KitCore.Guard(owner, "Drive", () => Drive.Tick(code, scene, stage)); if (step++ % 3 == 0) { Look(); foreach (var (who, b) in stage.Wrists()) { var doing = stage.Last.GetValueOrDefault(who) ?? who; if (b > bent.GetValueOrDefault(doing).b) bent[doing] = (b, stage.Now, who); } }
}
Console.WriteLine($"{stage.Now:0} s of the scene in {(DateTime.UtcNow - began).TotalSeconds:0} s; it ended: {stage.Ended ?? "no"}"); int bad = 0;
foreach (var (k, w) in worst.OrderByDescending(x => x.Value.mm)) { if (w.mm > most) bad++; Console.WriteLine($"{(w.mm > most ? "DEEP" : "ok  ")} {w.mm,5:0.0} mm  {k}  at {w.at:0.0} s ({w.doing}), {w.frames} looks"); }
foreach (var (k, b) in bent) Console.WriteLine($"      {b.b,5:0}°    at most the wrist bends in \"{k}\", at {b.at:0.0} s");
if (snaps != null) { Directory.CreateDirectory(snaps); foreach (var (k, all) in snap) if (worst[k].mm > most) Write(Path.Combine(snaps, k.Replace("  in  ", " in ").Replace(' ', '-') + ".obj"), all); }
if (bad > 0) Environment.ExitCode = 1; return Environment.ExitCode;

// SNAP=<folder>: the worst moment of each as an .obj, to look at.
List<(string, Vector3[], int[])> Picture(List<(string name, Stage.Thing of, Vector3[] pts)> movers, Stage.Thing at)
{
    var all = new List<(string, Vector3[], int[])> { ("at", new[] { at.Pos }, Array.Empty<int>()) }; foreach (var m in movers) if (m.of.Skin != null) { all.Add((m.name, m.pts, m.of.Model.Parts[all.Count(x => x.Item1 == m.name)].Triangles)); }
    foreach (var t in stage.Things) if (t.Seen && t.Model != null && t.Skin == null && t.Name is not ("floor" or "rug")) foreach (var p in t.Model.Parts) all.Add((t.Name, p.Points.Select(t.Out).ToArray(), p.Triangles)); return all;
}
/// <summary>FILM="from to step": the whole scene at those times, into the folder SNAP.</summary>
List<(string, Vector3[], int[])> Film()
{
    var all = new List<(string, Vector3[], int[])>(); foreach (var g in stage.Bent().GroupBy(b => b.of)) { int i = 0; foreach (var b in g) all.Add((b.of.Name, b.points, b.of.Model.Parts[i++].Triangles)); }
    foreach (var t in stage.Things) if (t.Seen && t.Model != null && t.Skin == null && t.Name is not ("floor" or "rug")) foreach (var p in t.Model.Parts) all.Add((t.Name, p.Points.Select(t.Out).ToArray(), p.Triangles)); return all;
}
void Write(string file, List<(string name, Vector3[] pts, int[] tri)> all)
{
    using var w = new StreamWriter(file); int n = 1; foreach (var (name, pts, tri) in all) { w.WriteLine("o " + name.Replace(' ', '_')); foreach (var p in pts) w.WriteLine(FormattableString.Invariant($"v {-p.X:0.####} {-p.Z:0.####} {p.Y:0.####}")); for (int i = 0; i < tri.Length; i += 3) w.WriteLine($"f {tri[i] + n} {tri[i + 1] + n} {tri[i + 2] + n}"); n += pts.Length; }
}

void Look()
{
    var solids = stage.Things.Where(t => t.Model != null && t.Skin == null && t.Seen).Select(t => (t, kind: Drive.Solid(t.Name))).Where(x => x.kind != "").ToList();
    var movers = stage.Bent().Select(b => (b.of.Name, b.of, b.points)).ToList(); foreach (var t in stage.Things) if (t.Seen && t.Model != null && Drive.Carried(t, stage)) movers.Add((t.Name, t, t.Model.Parts.SelectMany(p => p.Points).Select(t.Out).ToArray()));
    foreach (var (name, of, pts) in movers)
    {
        var lo = pts.Aggregate(Vector3.Min); var hi = pts.Aggregate(Vector3.Max);
        foreach (var (t, kind) in solids)
        {
            if (t.Is(of) || of.Is(t) || Drive.Allowed(name, t.Name, stage)) continue; double deep = 0;
            if (!rounds.TryGetValue(t.Model, out var r)) rounds[t.Model] = r = new Round(t.Model);
            if (kind == "box") { var a = t.Out(r.Lo); var b = t.Out(r.Hi); var l = Vector3.Min(a, b); var h = Vector3.Max(a, b); float top = t.Out(new(0, r.Top, 0)).Y; foreach (var p in pts) if (p.X > l.X && p.X < h.X && p.Z > l.Z && p.Z < h.Z && p.Y < top && p.Y > top - .3f) deep = Math.Max(deep, Math.Min(top - p.Y, Math.Min(Math.Min(p.X - l.X, h.X - p.X), Math.Min(p.Z - l.Z, h.Z - p.Z)))); }
            else { var c = t.Pos; if (c.X < lo.X - .1f || c.X > hi.X + .1f || c.Z < lo.Z - .1f || c.Z > hi.Z + .1f || c.Y > hi.Y || c.Y + .2f < lo.Y) continue; float size = t.Size.Y; foreach (var p in pts) deep = Math.Max(deep, r.Deep(t.Into(p)) * size); }
            if (deep <= .0005) continue; var key = $"{Drive.Group(name)}  in  {Drive.Group(t.Name)}"; if (Drive.Held(name, t, stage) is { } held) key = $"{name.Split(' ')[^1]}  in  {held}"; var w = worst.GetValueOrDefault(key); w.frames++; if (deep * 1000 > w.mm) { var who = string.Join(" ", name.Split(' ').Take(2)); w = (deep * 1000, stage.Now, stage.Last.GetValueOrDefault(who, "") + " " + t.Name, w.frames); if (snaps != null) snap[key] = Picture(movers, t); } worst[key] = w;
        }
    }
}

/// <summary>A thing that is round, more or less: how wide it is at each height, without what sticks out on one side.</summary>
sealed class Round
{
    public Vector3 Lo, Hi; /// <summary>The height of its highest large level face: a table's top, not the rim that stands up from it, nor a ledge below.</summary>
    public float Top; readonly float[] _wide; const float Slice = .0025f;
    public Round(Glb.Model m)
    {
        var pts = m.Parts.SelectMany(p => p.Triangles.SelectMany((_, i) => i % 3 != 0 ? Array.Empty<Vector3>() : Inside(p.Points[p.Triangles[i]], p.Points[p.Triangles[i + 1]], p.Points[p.Triangles[i + 2]]))).ToList(); Lo = pts.Aggregate(Vector3.Min); Hi = pts.Aggregate(Vector3.Max); int n = (int)((Hi.Y - Lo.Y) / Slice) + 1; var by = new float[n, 16];
        foreach (var p in pts) { int k = (int)((p.Y - Lo.Y) / Slice), a = (int)((Math.Atan2(p.Z, p.X) / (2 * Math.PI) + 1) * 16) % 16; by[k, a] = Math.Max(by[k, a], MathF.Sqrt(p.X * p.X + p.Z * p.Z)); }
        _wide = new float[n]; for (int k = 0; k < n; k++) { var s = Enumerable.Range(0, 16).Select(a => by[k, a]).OrderBy(x => x).ToArray(); _wide[k] = s[4]; }
        Level(m);
    }
    void Level(Glb.Model m)
    {
        var at = new Dictionary<int, float>(); foreach (var p in m.Parts) for (int i = 0; i < p.Triangles.Length; i += 3) { Vector3 a = p.Points[p.Triangles[i]], b = p.Points[p.Triangles[i + 1]], c = p.Points[p.Triangles[i + 2]]; var n = Vector3.Cross(b - a, c - a); if (p.Normals[p.Triangles[i]].Y > .95f) { int k = (int)MathF.Round((a.Y + b.Y + c.Y) / 3 * 2000); at[k] = at.GetValueOrDefault(k) + n.Length(); } }
        if (at.Count == 0) { Top = Hi.Y; return; }
        float Wide(int k) => at.GetValueOrDefault(k - 1) + at.GetValueOrDefault(k) + at.GetValueOrDefault(k + 1); float most = at.Keys.Max(Wide); Top = at.Where(x => Wide(x.Key) > most * .3f).OrderByDescending(x => x.Key).First() is var top && at.GetValueOrDefault(top.Key - 1) > top.Value ? (top.Key - 1) / 2000f : top.Key / 2000f;
        if (Environment.GetEnvironmentVariable("VERBOSE") == "1" || Environment.GetEnvironmentVariable("TELL") == "1") Console.WriteLine($"  the top of {m.Name}: {Top:0.0000} of {Hi.Y:0.0000}; level: " + string.Join(", ", at.OrderByDescending(x => x.Value).Take(4).Select(x => $"{x.Key / 2000f:0.0000} ({x.Value:0.000})")));
    }
    static IEnumerable<Vector3> Inside(Vector3 a, Vector3 b, Vector3 c) { int n = Math.Clamp((int)(Math.Max((a - b).Length(), Math.Max((b - c).Length(), (c - a).Length())) / .002f), 1, 40); for (int i = 0; i <= n; i++) for (int k = 0; k <= n - i; k++) yield return a + (b - a) * i / n + (c - a) * k / n; }
    public double Deep(Vector3 p) { int k = (int)Math.Floor((p.Y - Lo.Y) / Slice); if (k < 0 || k >= _wide.Length) return 0; double side = _wide[k] - Math.Sqrt(p.X * p.X + p.Z * p.Z); return side <= 0 ? 0 : Math.Min(side, Math.Min(p.Y - Lo.Y, Hi.Y - p.Y)); }
}

sealed class FakeGame : IGame
{
    public readonly Dictionary<string, object> Vars = new(); public bool InGame => true; public string Pack => ""; public int Turn => 4; public int StepNo => 1;
    public bool HasVar(string n) => Vars.ContainsKey(n); public bool IsDeclared(string n) => true; public IEnumerable<string> VarNames() => Vars.Keys; public object GetVar(string n) => Vars.GetValueOrDefault(n); public void SetVar(string n, object v) => Vars[n] = v; public void Run(string c) { } public bool Check(string r) => true; public object Eval(string e) => null;
    public void AddFunction(string n, Func<object[], object> f, Owner o) { } public string SaveSlot(Owner o) => ""; public void SetSaveSlot(Owner o, string j) { } public string SettingsPath(Owner o) => Path.Combine(Path.GetTempPath(), "scenetest-" + Environment.ProcessId + ".json");
}
