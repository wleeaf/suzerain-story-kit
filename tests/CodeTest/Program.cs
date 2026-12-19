using System.Reflection;
using System.Runtime.Loader;
using ModKit.Runtime;
using StoryKit;

// Story mods' code without the game: compile, cache, load, the fence, and every API call against a stand-in game.
// "examples <game>/KitLoader": compiles every mod in examples/ against the API, .NET and the game's code, as the game does.
if (args.Length >= 1 && args[0] == "examples") return Examples.Run(args.Length > 1 ? args[1] : null);
int failures = 0, checks = 0;
void Check(bool ok, string what) { checks++; if (!ok) { failures++; Console.WriteLine("FAIL " + what); } else if (Environment.GetEnvironmentVariable("VERBOSE") == "1") Console.WriteLine("ok   " + what); }

var root = Path.Combine(Path.GetTempPath(), "storykit-codetest-" + Environment.ProcessId);
Directory.CreateDirectory(root);
var cache = Path.Combine(root, ".code");
var refs = new List<string> { typeof(StoryCode).Assembly.Location };
refs.AddRange(((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")).Split(Path.PathSeparator).Where(p => !Path.GetFileName(p).StartsWith("Microsoft.CodeAnalysis")));

string Mod(string id, params (string file, string text)[] files)
{
    var dir = Path.Combine(root, id);
    foreach (var (file, text) in files)
    {
        var p = Path.Combine(dir, "code", file);
        Directory.CreateDirectory(Path.GetDirectoryName(p));
        File.WriteAllText(p, text);
    }
    return dir;
}
List<string> Sources(string dir) => Directory.GetFiles(Path.Combine(dir, "code"), "*.cs", SearchOption.AllDirectories).OrderBy(p => p, StringComparer.Ordinal).ToList();

// ---- 1. A mod that uses the whole API ----
var good = Mod("loan-mod", ("Loan.cs", """
    public class Loan : StoryCode
    {
        public static List<string> Seen = new();
        public override void Start()
        {
            Log.Info("hello from " + Mod.Name);
            bool loud = Settings.Bool("announce", true, "Announce the loan");
            Seen.Add("start " + loud);
            Story.NewGame += () => Seen.Add("new game");
            Story.TurnStarted += t => { Seen.Add("turn " + t); if (Story.IsSordland && t == 3) Story.Enable("MyMod_Loan"); };
            Story.DecisionFinished += d =>
            {
                if (d.Is("MyMod_Loan") && d.Chose(0))
                {
                    Vars.Set("MyMod.LoanTaken", true);
                    Vars.Add("BaseGame.GovernmentBudget", 2);
                    var debts = Saved.Get("debts", new List<int>());
                    debts.Add(50);
                    Saved.Set("debts", debts);
                }
            };
            Script.Function("MyMod.Interest", (double turns) => turns * 2);
            Script.Action("MyMod.Note", (string s) => Seen.Add("note " + s));
        }
    }
    """), ("sub/Helper.cs", "static class Helper { public static int Two => 2; }"));
var r = CodeCompiler.Build("loan-mod", good, Sources(good), new List<string>(), refs, cache, "stamp 1");
Check(r.Ok && !r.FromCache, "the good mod compiles: " + string.Join("; ", r.Errors));
Console.WriteLine($"compiled in {r.Milliseconds} ms");
var again = CodeCompiler.Build("loan-mod", good, Sources(good), new List<string>(), refs, cache, "stamp 1");
Check(again.Ok && again.FromCache && again.Dll == r.Dll, "the same sources come from the cache");
var restamped = CodeCompiler.Build("loan-mod", good, Sources(good), new List<string>(), refs, cache, "stamp 2");
Check(restamped.Ok && !restamped.FromCache && restamped.Dll != r.Dll && !File.Exists(r.Dll), "a new stamp compiles again and drops the old DLL");

// ---- 2. A mod that doesn't compile: errors name the file and line ----
var bad = Mod("bad-mod", ("Broken.cs", "public class Broken : StoryCode\n{\n    public override void Start() { int x = \"text\"; }\n}\n"));
var rb = CodeCompiler.Build("bad-mod", bad, Sources(bad), new List<string>(), refs, cache, "stamp 1");
Check(!rb.Ok && rb.Errors.Count > 0 && rb.Errors[0].StartsWith("code/Broken.cs(3,"), "a compile error names code/Broken.cs and its line: " + string.Join("; ", rb.Errors));
Check(!Directory.GetFiles(cache, "bad-mod.*").Any(), "a failed build leaves nothing in the cache");

// ---- 3. Run the good mod against the stand-in game ----
var game = new FakeGame();
KitCore.Game = game;
Story.Fragments = game;
var logLines = new List<string>();
var asm = AssemblyLoadContext.Default.LoadFromAssemblyPath(restamped.Dll);
var info = new ModInfo("loan-mod", "Loan Mod", "1.0.0", good);
var log = new ModLog((l, s) => logLines.Add($"{l} {s}"));
var owner = new Owner(info, log);
KitCore.Owners[asm] = owner;
var type = asm.GetType("Loan");
var code = (StoryCode)Activator.CreateInstance(type);
code.Mod = info; code.Log = log;
game.SettingsDir = Path.Combine(root, ".settings");
KitCore.Guard(owner, "Start", code.Start);
var seen = (List<string>)type.GetField("Seen").GetValue(null);
Check(seen.Contains("start True"), "Start ran and read a setting's default");
Check(File.Exists(Path.Combine(game.SettingsDir, "loan-mod.json")) && File.ReadAllText(Path.Combine(game.SettingsDir, "loan-mod.json")).Contains("Announce the loan"), "the settings file is written with its label");
Check(logLines.Any(l => l == "0 hello from Loan Mod"), "Log.Info reaches the log");
Check(game.Functions.ContainsKey("MyMod.Interest") && game.Functions.ContainsKey("MyMod.Note"), "script functions are registered");

game.Playing = true; game.Pack = "StoryPack_Main";
Story.FireNewGame();
Story.FireTurnStarted(3);
Check(seen.Contains("new game") && seen.Contains("turn 3"), "NewGame and TurnStarted reach the handlers");
Check(game.Enabled.Contains("MyMod_Loan"), "Story.Enable from a handler");
var decision = new Decision("MyMod_Loan", "Loan", new[] { new DecisionOption(0, "Take it", "", ""), new DecisionOption(1, "Refuse", "", "") }, new DecisionOption(0, "Take it", "", ""));
game.Vars["BaseGame.GovernmentBudget"] = 10.0;
Story.FireDecisionFinished(decision);
Check(game.Vars.TryGetValue("MyMod.LoanTaken", out var lt) && lt is true, "Vars.Set from a decision handler");
Check(game.Vars["BaseGame.GovernmentBudget"] is 12.0, "Vars.Add");
Check(Vars.Names("BaseGame.").SequenceEqual(new[] { "BaseGame.GovernmentBudget" }) && Vars.Names().Contains("MyMod.LoanTaken"), "Vars.Names lists by prefix");
Check(logLines.Count(l => l.StartsWith("1 Vars.Set(\"MyMod.LoanTaken\")") && l.Contains("saves won't keep it")) == 1
      && !logLines.Any(l => l.Contains("GovernmentBudget")), "setting an undeclared variable warns the mod once; a declared one doesn't");
Check(game.Slots.TryGetValue("loan-mod", out var slot) && slot.Contains("[50]"), "Saved.Set writes the mod's slot: " + slot);
Story.FireDecisionFinished(decision);
Check(game.Slots["loan-mod"].Contains("[50,50]"), "Saved.Get reads it back and adds to it");
Story.FireGameLoaded();   // a load forgets the cache: the slot is read again
game.Slots["loan-mod"] = "{\"debts\":[7]}";
Story.FireDecisionFinished(decision);
Check(game.Slots["loan-mod"].Contains("[7,50]"), "after a load, Saved reads the loaded game's data");
Check(Equals(game.Functions["MyMod.Interest"](new object[] { 3.0 }), 6.0), "a script function computes with its typed argument");
game.Functions["MyMod.Note"](new object[] { "hi" });
Check(seen.Contains("note hi"), "a script action runs");

// ---- 4. The fence ----
var thrower = Mod("throw-mod", ("Throw.cs", """
    public class Throw : StoryCode
    {
        public static int Calls;
        public override void Start() { Story.StepStarted += () => { Calls++; throw new InvalidOperationException("boom " + Calls); }; }
    }
    """));
var rt = CodeCompiler.Build("throw-mod", thrower, Sources(thrower), new List<string>(), refs, cache, "stamp 1");
Check(rt.Ok, "the throwing mod compiles");
var tasm = AssemblyLoadContext.Default.LoadFromAssemblyPath(rt.Dll);
var tlog = new List<string>();
var towner = new Owner(new ModInfo("throw-mod", "Throw Mod", "1", thrower), new ModLog((l, s) => tlog.Add(s)));
KitCore.Owners[tasm] = towner;
string disabledWhy = null;
KitCore.OnDisabled = (o, where, msg) => disabledWhy = $"{o.Mod.Id} {where}";
var tcode = (StoryCode)Activator.CreateInstance(tasm.GetType("Throw"));
KitCore.Guard(towner, "Start", tcode.Start);
int okCalls = 0;
Story.StepStarted += () => okCalls++;   // another subscriber (this test's assembly has no owner)
for (int i = 0; i < 8; i++) Story.FireStepStarted();
var calls = (int)tasm.GetType("Throw").GetField("Calls").GetValue(null);
Check(calls == Owner.MaxErrors, $"a throwing handler stops being called after {Owner.MaxErrors} errors (called {calls})");
Check(okCalls == 8, "other handlers keep running");
Check(towner.Disabled && disabledWhy == "throw-mod Story.StepStarted", "the mod is switched off and reported: " + disabledWhy);
Check(tlog.Any(l => l.Contains("boom 1") && l.Contains("Story.StepStarted")), "the error is logged with where it happened");
Check(!tlog.Any(l => l.Contains("StoryKit.KitCore.Guard")), "the API's own frames are left out of the stack");

// ---- 5. Errors that help: a variable set outside a game, a bad function name ----
game.Playing = false;
try { Vars.Set("A.B", true); Check(false, "Vars.Set outside a game throws"); }
catch (InvalidOperationException e) { Check(e.Message.Contains("no game running"), "Vars.Set outside a game says why"); }
game.Playing = true;
try { Script.Function("bad name!", () => 1); Check(false, "a bad function name throws"); }
catch (ArgumentException e) { Check(e.Message.Contains("not a function name"), "a bad function name says why"); }
try { Vars.Set("A.B", new object()); Check(false, "an object can't be a variable"); }
catch (ArgumentException e) { Check(e.Message.Contains("can't be a variable"), "Vars.Set with an object says why"); }

if (!args.Contains("keep")) try { Directory.Delete(root, true); } catch { }
Console.WriteLine(failures == 0 ? $"All {checks} checks passed." : $"{failures} of {checks} checks FAILED.");
return failures == 0 ? 0 : 1;

sealed class FakeGame : IGame, IFragments
{
    public bool Playing;
    public string Pack { get; set; } = "";
    public string SettingsDir;
    public readonly Dictionary<string, object> Vars = new();
    public readonly Dictionary<string, string> Slots = new();
    public readonly Dictionary<string, Func<object[], object>> Functions = new();
    public readonly List<string> Enabled = new();
    public bool InGame => Playing;
    public int Turn => 3;
    public int StepNo => 1;
    public bool HasVar(string name) => Vars.ContainsKey(name);
    public readonly HashSet<string> Declared = new() { "BaseGame.GovernmentBudget" };
    public bool IsDeclared(string name) => Declared.Contains(name);
    public IEnumerable<string> VarNames() => Declared.Concat(Vars.Keys).Distinct();
    public object GetVar(string name) => Vars.TryGetValue(name, out var v) ? v : null;
    public void SetVar(string name, object value) => Vars[name] = value;
    public void Run(string code) { }
    public bool Check(string rule) => true;
    public object Eval(string expression) => null;
    public void AddFunction(string name, Func<object[], object> fn, Owner owner) => Functions[name] = fn;
    public string SaveSlot(Owner owner) => Slots.TryGetValue(owner.Mod.Id, out var s) ? s : "";
    public void SetSaveSlot(Owner owner, string json) => Slots[owner.Mod.Id] = json;
    public string SettingsPath(Owner owner) => Path.Combine(SettingsDir, owner.Mod.Id + ".json");
    public bool Enable(string name) { Enabled.Add(name); return true; }
    public bool IsDone(string name) => false;
    public bool IsWaiting(string name) => false;
}

static class Examples
{
    public static int Run(string kitLoader)
    {
        var refs = new List<string> { typeof(StoryCode).Assembly.Location };
        refs.AddRange(((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")).Split(Path.PathSeparator).Where(p => !Path.GetFileName(p).StartsWith("Microsoft.CodeAnalysis")));
        if (kitLoader != null)
        {
            refs.AddRange(Directory.GetFiles(Path.Combine(kitLoader, "Interop"), "*.dll").OrderBy(p => p, StringComparer.Ordinal));
            foreach (var n in new[] { "0Harmony", "Il2CppInterop.Runtime", "Il2CppInterop.Common", "KitLoader.Api" })
                if (File.Exists(Path.Combine(kitLoader, "core", n + ".dll"))) refs.Add(Path.Combine(kitLoader, "core", n + ".dll"));
        }
        var dir = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../examples"));
        var cache = Path.Combine(Path.GetTempPath(), "storykit-examples-" + Environment.ProcessId);
        int bad = 0;
        foreach (var mod in Directory.GetDirectories(dir).OrderBy(d => d, StringComparer.Ordinal))
        {
            var code = Path.Combine(mod, "code");
            if (!Directory.Exists(code)) continue;
            var sources = Directory.GetFiles(code, "*.cs", SearchOption.AllDirectories).OrderBy(p => p, StringComparer.Ordinal).ToList();
            var r = CodeCompiler.Build(Path.GetFileName(mod), mod, sources, new List<string>(), refs, cache, "examples");
            Console.WriteLine($"{(r.Ok ? "ok  " : "FAIL")} {Path.GetFileName(mod)} ({sources.Count} file(s), {r.Milliseconds} ms)");
            foreach (var e in r.Errors) Console.WriteLine("     " + e);
            foreach (var w in r.Warnings) Console.WriteLine("     warning " + w);
            if (!r.Ok) bad++;
        }
        try { Directory.Delete(cache, true); } catch { }
        return bad == 0 ? 0 : 1;
    }
}
