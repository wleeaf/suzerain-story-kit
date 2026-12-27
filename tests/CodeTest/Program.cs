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

// ---- 2b. The docs' 3D scene examples, with the games to copy, compile as a mod's own code ----
{
    var repo = AppContext.BaseDirectory; while (repo != null && !File.Exists(Path.Combine(repo, "docs", "code.md"))) repo = Path.GetDirectoryName(repo);
    var doc = File.ReadAllText(Path.Combine(repo, "docs", "code.md"));
    string Block(string has) => doc.Split("```csharp").Skip(1).Select(b => b.Split("```")[0]).Single(b => b.Contains(has));
    var docs = Mod("docs-mod", ("Safe.cs", Block("class Safe")), ("Game.cs", "using StoryKit.Tabletop;\npublic static class Game { public static async System.Threading.Tasks.Task Run(Scene3D scene) {\n" + Block("new Table(scene") + "\n} }"),
        ("Hands.cs", "public static class Hands { public static async System.Threading.Tasks.Task Run(Scene3D scene) {\n" + Block("new Hand(scene") + "\n} }"),
        ("Chess.cs", File.ReadAllText(Path.Combine(repo, "parts", "chess", "Chess.cs"))), ("Draughts.cs", File.ReadAllText(Path.Combine(repo, "parts", "draughts", "Draughts.cs"))));
    var rd = CodeCompiler.Build("docs-mod", docs, Sources(docs), new List<string>(), refs, cache, "stamp 1");
    Check(rd.Ok, "the docs' scene examples and both games compile: " + string.Join("; ", rd.Errors));
}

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
Settings.FlushAll();   // as the runtime does after every mod's Start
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

// ---- 6. Harmony patches are fenced ----
var fenceSrc = Mod("fence-mod", ("Fence.cs", """
    using System.Runtime.CompilerServices;
    using HarmonyLib;

    public static class Target
    {
        [MethodImpl(MethodImplOptions.NoInlining)] public static int Run(int x) => x * 2;
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Act(List<string> seen) => seen.Add("act");
    }

    [HarmonyPatch(typeof(Target), nameof(Target.Run))]
    static class RunPatch
    {
        public static int Mode;
        static bool Prefix(ref int __result)
        {
            if (Mode == 1) throw new InvalidOperationException("prefix boom");
            if (Mode == 2) { __result = -1; return false; }
            return true;
        }
        static void Postfix() { if (Mode == 3) throw new InvalidOperationException("postfix boom"); }
    }

    // Applied by hand, so marked: the fence finds it by its attribute. Its out parameter gets its default.
    static class ByHand
    {
        [HarmonyPrefix] static void Before(List<string> seen, out int __state) { __state = 1; if (seen.Count > 0) throw new InvalidOperationException("by hand boom"); }
        // A pass-through postfix: a shape the fence leaves as written.
        [HarmonyPostfix] static int PassThrough(int __result) => __result;
    }

    public class FenceMod : StoryCode
    {
        public static Harmony H;
        public override void Start()
        {
            H = new Harmony("fence-mod");
            H.CreateClassProcessor(typeof(RunPatch)).Patch();
            H.Patch(AccessTools.Method(typeof(Target), nameof(Target.Act)), prefix: new HarmonyMethod(AccessTools.Method(typeof(ByHand), "Before")));
        }
    }
    """));
var rf = CodeCompiler.Build("fence-mod", fenceSrc, Sources(fenceSrc), new List<string>(), refs, cache, "stamp 1");
Check(rf.Ok, "the patch mod compiles: " + string.Join("; ", rf.Errors.Concat(rf.Notes)));
Check(rf.Fenced.OrderBy(x => x).SequenceEqual(new[] { "ByHand.Before", "RunPatch.Postfix", "RunPatch.Prefix" }), "the fence wraps the prefix, the postfix and the marked method, not the pass-through: " + string.Join(", ", rf.Fenced));
var rfCached = CodeCompiler.Build("fence-mod", fenceSrc, Sources(fenceSrc), new List<string>(), refs, cache, "stamp 1");
Check(rfCached.FromCache && rfCached.Fenced.Count == 3, "a build from the cache knows what was fenced");
// Harmony (MonoMod 22, as KitLoader ships) patches on .NET 6, the game's runtime; a newer one is skipped.
if (Environment.Version.Major != 6) Console.WriteLine($"skip the patch run: .NET {Environment.Version} (Harmony needs .NET 6, the game's)");
else
{
    var fasm = AssemblyLoadContext.Default.LoadFromAssemblyPath(rf.Dll);
    var flog = new List<string>();
    var fowner = new Owner(new ModInfo("fence-mod", "Fence Mod", "1", fenceSrc), new ModLog((l, s) => flog.Add(s)));
    KitCore.Owners[fasm] = fowner;
    KitCore.Guard(fowner, "Start", ((StoryCode)Activator.CreateInstance(fasm.GetType("FenceMod"))).Start);
    var run = fasm.GetType("Target").GetMethod("Run");
    var act = fasm.GetType("Target").GetMethod("Act");
    var mode = fasm.GetType("RunPatch").GetField("Mode");
    int Run(int m) { mode.SetValue(null, m); return (int)run.Invoke(null, new object[] { 3 }); }
    Check(Run(0) == 6 && Run(2) == -1, "the patches work through the fence (a prefix can still skip the original)");
    Check(Run(1) == 6 && fowner.Errors == 1, "a prefix that throws: the game's method runs, and the error counts");
    Check(Run(1) == 6 && fowner.Errors == 2 && flog.Count(l => l.Contains("the Harmony patch RunPatch.Prefix")) == 1, "the same patch failing again counts, and is named once: " + string.Join(" | ", flog));
    Check(Run(3) == 6 && fowner.Errors == 3 && flog.Any(l => l.Contains("RunPatch.Postfix") && l.Contains("postfix boom")), "a postfix that throws doesn't reach the caller");
    var actSeen = new List<string> { "x" };
    act.Invoke(null, new object[] { actSeen });
    Check(actSeen.Contains("act") && fowner.Errors == 4 && flog.Any(l => l.Contains("ByHand.Before")), "a marked patch applied by hand is fenced (its out parameter is set)");
    Run(1);
    Check(fowner.Disabled, $"patch errors count toward the limit of {Owner.MaxErrors}: the mod is switched off");
    Check(Run(2) == 6, "once the mod is off, its patches step aside");
    // A mod the player switches off: its handlers and Update wait, and go on when it is on again.
    var pausedOwner = new Owner(new ModInfo("p", "P", "1", fenceSrc), new ModLog((l, s) => { }));
    int ranWhile = 0;
    pausedOwner.Paused = true; KitCore.Guard(pausedOwner, "x", () => ranWhile++);
    Check(pausedOwner.Disabled && ranWhile == 0, "nothing of a mod that is switched off runs");
    pausedOwner.Paused = false; KitCore.Guard(pausedOwner, "x", () => ranWhile++);
    Check(!pausedOwner.Disabled && ranWhile == 1, "switched on again, it goes on");
    pausedOwner.Disabled = true; pausedOwner.Paused = true; pausedOwner.Paused = false;
    Check(pausedOwner.Disabled, "one that failed too often stays off for the session");
    ((HarmonyLib.Harmony)fasm.GetType("FenceMod").GetField("H").GetValue(null)).UnpatchSelf();
}

// A shape the fence can't wrap: compiled as written, with a note; and an error keeps the author's line.
var oddSrc = Mod("odd-patch", ("Odd.cs", """
    using HarmonyLib;
    [HarmonyPatch(typeof(string), nameof(string.Trim), new Type[0])]
    static class OddPatch
    {
        static bool Prefix() => throw new InvalidOperationException("no");
    }
    """));
var ro = CodeCompiler.Build("odd-patch", oddSrc, Sources(oddSrc), new List<string>(), refs, cache, "stamp 1");
Check(ro.Ok && ro.Fenced.Count == 0 && ro.Notes.Any(n => n.Contains("without the kit's fence")), "wrapped code that doesn't compile falls back to the original, with a note: " + string.Join("; ", ro.Notes));
var badPatch = Mod("bad-patch", ("Bad.cs", "using HarmonyLib;\n[HarmonyPatch(typeof(string), \"Trim\", new Type[0])]\nstatic class P\n{\n    static void Postfix() { int x = \"text\"; }\n}\n"));
var rbp = CodeCompiler.Build("bad-patch", badPatch, Sources(badPatch), new List<string>(), refs, cache, "stamp 1");
Check(!rbp.Ok && rbp.Errors.Count == 1 && rbp.Errors[0].StartsWith("code/Bad.cs(5,"), "an error in a patch names the author's line: " + string.Join("; ", rbp.Errors));

// ---- 7. Settings: choices, keys, and writes batched ----
var input = new FakeInput();
Keys.Input = input;
var setSrc = Mod("set-mod", ("Set.cs", """
    public enum Mode { off, unmuted, muted }
    public class SetMod : StoryCode
    {
        public static List<string> Got = new();
        public override void Start()
        {
            Got.Add(Settings.Choice("mode", "muted", new[] { "off", "unmuted", "muted" }, "Mode"));
            Got.Add(Settings.Choice("mode2", Mode.muted, "Mode two").ToString());
            Got.Add(Settings.Key("key", "F8", "A key"));
            Got.Add(Settings.Key("key2", "F8", "Another key"));
            Settings.Changed += key => Changes.Add(key + " " + Settings.Choice("mode", "muted", new[] { "off", "unmuted", "muted" }) + " " + Settings.Int("loud", 40, 0, 100, "How loud", 5));
            Settings.Int("loud", 40, 0, 100, "How loud", 5); Settings.Text("name", "Bo", "A name"); Settings.Int("rate", 5, "A rate"); Settings.Bool("bare", true);
            Got.Add(Settings.Choice("fresh", "on", new[] { "off", "on" }, "Not in the file yet"));
        }
        public static List<string> Changes = new();
        public static void Count(int n) { for (int i = 1; i <= n; i++) Settings.Set("count", i); }
    }
    """));
var rs = CodeCompiler.Build("set-mod", setSrc, Sources(setSrc), new List<string>(), refs, cache, "stamp 1");
Check(rs.Ok, "the settings mod compiles: " + string.Join("; ", rs.Errors));
var setFile = Path.Combine(game.SettingsDir, "set-mod.json");
File.WriteAllText(setFile, "{ \"settings\": { \"mode\": \"UNMUTED\", \"mode2\": \"loud\", \"key\": \"NoSuchKey\", \"key2\": \"f1\" } }");
var sasm = AssemblyLoadContext.Default.LoadFromAssemblyPath(rs.Dll);
var slog = new List<string>();
var sowner = new Owner(new ModInfo("set-mod", "Set Mod", "1", setSrc), new ModLog((l, s) => slog.Add(s)));
KitCore.Owners[sasm] = sowner;
var sType = sasm.GetType("SetMod");
KitCore.Guard(sowner, "Start", ((StoryCode)Activator.CreateInstance(sType)).Start);
var got = (List<string>)sType.GetField("Got").GetValue(null);
Check(got.SequenceEqual(new[] { "unmuted", "muted", "F8", "f1", "on" }), "a choice matches in any case and comes back as written; a bad choice or key falls back: " + string.Join(", ", got));
Check(slog.Any(l => l.Contains("\"mode2\"") && l.Contains("off, unmuted, muted")) && slog.Any(l => l.Contains("no key \"NoSuchKey\"")), "a value that doesn't fit is noted with the options: " + string.Join(" | ", slog));
Check(!File.ReadAllText(setFile).Contains("\"fresh\""), "settings asked for in Start aren't written one by one");
Settings.FlushAll();
var setJson = File.ReadAllText(setFile);
Check(setJson.Contains("\"options\"") && setJson.Contains("\"unmuted\",") && setJson.Contains("Input System names") && setJson.Contains("\"fresh\": \"on\""), "the file lists each choice's options and what a key may be");
Check(setJson.Contains("\"mode2\": \"loud\""), "the player's value stays in the file even when it doesn't fit");
Settings.WriteDelayMs = 200;
var before = File.GetLastWriteTimeUtc(setFile);
sType.GetMethod("Count").Invoke(null, new object[] { 500 });
Check(!File.ReadAllText(setFile).Contains("\"count\""), "Settings.Set doesn't write the file at once");
Thread.Sleep(800);
Check(File.ReadAllText(setFile).Contains("\"count\": 500"), "a moment after the last change the file has the last value");
sType.GetMethod("Count").Invoke(null, new object[] { 7 });
Settings.FlushAll();   // what the runtime does when the game closes
Check(File.ReadAllText(setFile).Contains("\"count\": 7"), "pending changes are written when the game closes");

// the page Mod Options: what was asked for with a label, what each may be, and what a change does
{
    var asked = Settings.Asked().Where(i => i.Owner == sowner).ToList(); Settings.Item I(string k) => asked.Find(i => i.Key == k); var changes = (List<string>)sType.GetField("Changes").GetValue(null);
    Check(I("mode") != null && I("bare") == null && I("mode").Label == "Mode", "the page lists what has a label: " + string.Join(", ", asked.Select(i => i.Key)));
    var (words, stands) = ModOptionsText.Values(I("mode")); Check(words.Count == 3 && ModOptionsText.Shown(words[stands]) == "unmuted", "a choice stands where the player's value is");
    Settings.Choose(I("mode"), words[0]); Check(changes.SequenceEqual(new[] { "mode off 40" }), "the mod hears of a change and reads the new value: " + string.Join(", ", changes)); Settings.Choose(I("mode"), words[0]); Check(changes.Count == 1, "the same again is no change");
    Settings.Choose(I("loud"), ModOptionsText.At(I("loud"), 3)); Check(changes[^1] == "loud off 15" && I("loud").Step == 5, "a slider's step is its value: " + changes[^1]);
    var (nums, n) = ModOptionsText.Values(I("rate")); Check(ModOptionsText.Shown(nums[n]) == "5" && ModOptionsText.Shown(nums[n + 1]) == "6", "a number without limits goes up and down by one"); var (keys, _) = ModOptionsText.Values(I("key")); Check(keys.Count > 40, "a key goes through the keyboard");
    Check(!ModOptionsText.CanShow(I("name")) && ModOptionsText.CanShow(I("rate")), "a free text is changed in the file"); Settings.FlushAll(); Check(File.ReadAllText(setFile).Contains("\"loud\": 15"), "and what was chosen is kept");
}

// ---- 8. Game, Ui, lines, the log from threads ----
var window = new FakeWindow { IsFocused = false };
Game.Window = window;
var ui = new FakeUi();
Ui.View = ui;
var gameSrc = Mod("game-mod", ("GameMod.cs", """
    public class GameMod : StoryCode
    {
        public static List<string> Seen = new();
        public override void Start()
        {
            Seen.Add("focused " + Game.Focused);
            Game.FocusChanged += f => Seen.Add("focus " + f);
            Game.Quitting += () => { Seen.Add("quitting"); throw new InvalidOperationException("quit boom"); };
            Story.LineShown += l => Seen.Add($"line {l.Text} {l.AutoAdvanced}");
            Ui.Notice("Marked 3 reports as read.");
            Ui.Notice("long", 999);
            // System.IO and System.Threading.Tasks need no using.
            Seen.Add(Path.GetFileName("a/b.txt") + " " + Task.CompletedTask.IsCompleted);
            var tasks = Enumerable.Range(0, 8).Select(i => Task.Run(() => { for (int j = 0; j < 500; j++) Log.Info("t" + i); })).ToArray();
            Task.WaitAll(tasks);
        }
    }
    """));
var rg = CodeCompiler.Build("game-mod", gameSrc, Sources(gameSrc), new List<string>(), refs, cache, "stamp 1");
Check(rg.Ok, "the game mod compiles (System.IO and Tasks in scope): " + string.Join("; ", rg.Errors));
var gasm = AssemblyLoadContext.Default.LoadFromAssemblyPath(rg.Dll);
var glog = new List<string>();   // not thread-safe on purpose: ModLog writes one line at a time
var gowner = new Owner(new ModInfo("game-mod", "Game Mod", "1", gameSrc), new ModLog((l, s) => glog.Add(s)));
KitCore.Owners[gasm] = gowner;
var gcode = (StoryCode)Activator.CreateInstance(gasm.GetType("GameMod"));
gcode.Mod = gowner.Mod; gcode.Log = gowner.Log;
KitCore.Guard(gowner, "Start", gcode.Start);
var gseen = (List<string>)gasm.GetType("GameMod").GetField("Seen").GetValue(null);
Check(gseen.Contains("focused False") && gseen.Contains("b.txt True"), "Game.Focused reads the window");
Check(glog.Count(l => l.StartsWith("t")) == 4000, $"ModLog from 8 threads at once keeps every line ({glog.Count(l => l.StartsWith("t"))} of 4000)");
Check(ui.Shown.SequenceEqual(new[] { "Marked 3 reports as read. 3", "long 30" }), "Ui.Notice reaches the screen, its time kept within 0.5-30 s: " + string.Join(", ", ui.Shown));
Game.FireFocusChanged(true);
Check(gseen.Contains("focus True") && Game.WantsFocus, "Game.FocusChanged reaches the handler");
Game.FireQuitting();
Check(gseen.Contains("quitting") && gowner.Errors == 1, "Game.Quitting runs behind the fence");
Story.FireLineShown(new Line("Anton", "Anton Kruger", "Again.", false, "0x1", "conversation", autoAdvanced: true));
Check(gseen.Contains("line Again. True"), "Line.AutoAdvanced reaches the handler");

// ---- 9. await: back on the main thread, behind the fence; blocking on a task doesn't hang ----
(Owner owner, List<string> log, Type type) LoadMod(string id, string className, string source, IReadOnlyList<string> libs = null)
{
    var dir = Mod(id, (className + ".cs", source));
    var r = CodeCompiler.Build(id, dir, Sources(dir), libs ?? new List<string>(), refs, cache, "stamp 1");
    Check(r.Ok, $"{id} compiles: " + string.Join("; ", r.Errors));
    var a = AssemblyLoadContext.Default.LoadFromAssemblyPath(r.Dll);
    var l = new List<string>();
    var o = new Owner(new ModInfo(id, id, "1", dir), new ModLog((_, s) => l.Add(s)));
    KitCore.Owners[a] = o;
    return (o, l, a.GetType(className));
}
const string AsyncSource = """
    public static class CLASS
    {
        public static List<string> Seen = new();
        static int T => Environment.CurrentManagedThreadId;
        public static async void Boom() { await Task.Delay(5); Seen.Add("boom on " + T); throw new InvalidOperationException("async boom"); }
        public static async void After() { Seen.Add("before " + T); await Task.Delay(5); Seen.Add("after " + T); await Task.Yield(); Seen.Add("again " + T); }
        static async Task<int> Load() { await Task.Delay(5); await Task.Delay(5); return 42; }
        public static void Block() => Seen.Add("got " + Load().Result);
        public static async Task Chain() { for (int i = 0; i < 20; i++) await Task.Delay(1); }
        public static void BlockChain() { Chain().Wait(); Seen.Add("chain done"); }
        public static void Spin() { var t = Load(); while (!t.IsCompleted) { } Seen.Add("spun " + t.Result); }
        public static async void Quick() { await Task.Yield(); Seen.Add("quick " + T); }
        public static void Hold() { System.Threading.Thread.Sleep(300); }
    }
    """;
var (ao, alog, at) = LoadMod("async-mod", "AsyncMod", AsyncSource.Replace("CLASS", "AsyncMod"));
var (bo, blog, bt) = LoadMod("async-mod.two", "AsyncTwo", AsyncSource.Replace("CLASS", "AsyncTwo"));
Action Of(Type t, string m) => (Action)Delegate.CreateDelegate(typeof(Action), t.GetMethod(m));
List<string> SeenBy(Type t) => (List<string>)t.GetField("Seen").GetValue(null);
var aseen = SeenBy(at);
var bseen = SeenBy(bt);
bool Frames(Func<bool> until, int ms = 5000)
{
    var clock = System.Diagnostics.Stopwatch.StartNew();
    while (!until()) { if (clock.ElapsedMilliseconds > ms) return false; MainThread.Pump(); Thread.Yield(); }
    return true;
}
// A mod that hangs must fail the test, not hang it: the game's main thread is a thread of its own here.
bool OnMain(Action body, int ms = 20000)
{
    Exception error = null;
    var t = new Thread(() => { try { MainThread.Attach(KitCore.Ambient); body(); } catch (Exception e) { error = e; } finally { MainThread.Detach(); } }) { IsBackground = true };
    t.Start();
    if (!t.Join(ms)) return false;
    if (error != null) { Console.WriteLine(error); return false; }
    return true;
}
Check(OnMain(() =>
{
    int me = Environment.CurrentManagedThreadId;
    var outer = SynchronizationContext.Current;
    KitCore.Guard(ao, "Test", Of(at, "After"));
    Check(SynchronizationContext.Current == outer, "the context is put back after the call");
    Check(Frames(() => aseen.Count == 3) && aseen.SequenceEqual(new[] { "before " + me, "after " + me, "again " + me }), $"after an await the mod's code is on the main thread ({me}): " + string.Join(", ", aseen));
    aseen.Clear();
    KitCore.Guard(ao, "Test", Of(at, "Boom"));
    Check(Frames(() => ao.Errors == 1) && alog.Any(l => l.Contains("async boom") && l.Contains("after an await")), "an async void method's exception counts against its mod: " + string.Join(" | ", alog));
}), "awaiting");
aseen.Clear();
Check(OnMain(() => { KitCore.Guard(ao, "Test", Of(at, "Block")); Check(aseen.SequenceEqual(new[] { "got 42" }), "a mod that blocks on .Result gets it: " + string.Join(", ", aseen)); }), "a mod that blocks on .Result doesn't hang the game");
aseen.Clear();
var chainClock = System.Diagnostics.Stopwatch.StartNew();
Check(OnMain(() => KitCore.Guard(ao, "Test", Of(at, "BlockChain"))) && aseen.Contains("chain done") && chainClock.ElapsedMilliseconds < 5000, $"a wait on many awaits goes on after the first ({chainClock.ElapsedMilliseconds} ms)");
aseen.Clear();
Check(OnMain(() => KitCore.Guard(ao, "Test", Of(at, "Spin"))) && aseen.Contains("spun 42"), "a mod that waits for a task in a busy loop doesn't hang the game");
aseen.Clear();
// One mod sleeping: what another posted waits for the frame, on the main thread.
Check(OnMain(() =>
{
    int me = Environment.CurrentManagedThreadId;
    KitCore.Guard(bo, "Test", Of(bt, "Quick"));
    KitCore.Guard(ao, "Test", Of(at, "Hold"));
    Check(bseen.Count == 0, "another mod's code isn't run on a worker while one mod waits: " + string.Join(", ", bseen));
    Check(Frames(() => bseen.Count == 1) && bseen[0] == "quick " + me, "it runs on the main thread at the next frame");
    // Called by the game itself (a Harmony patch): the ambient context, the mod named by the stack.
    Of(bt, "Boom")();
    Check(Frames(() => bo.Errors == 1) && blog.Any(l => l.Contains("async boom")), "async code started in a patch counts against its mod too: " + string.Join(" | ", blog));
    // While another mod's code is running, a patch's exception is still its own mod's.
    int before = ao.Errors;
    KitCore.Guard(ao, "Test", Of(bt, "Boom"));
    Check(Frames(() => bo.Errors == 2) && ao.Errors == before, "an exception counts against the mod it came out of");
    bseen.Clear();
    KitCore.Guard(bo, "Test", Of(bt, "Quick"));
    bo.Disabled = true;
    MainThread.Pump(); MainThread.Pump();
    Check(bseen.Count == 0, "a mod that was switched off gets nothing more");
    bo.Disabled = false;
    int sent = 0;
    var worker = Task.Run(() => { ao.Context.Send(_ => sent = Environment.CurrentManagedThreadId, null); try { ao.Context.Send(_ => throw new InvalidOperationException("sent"), null); } catch (InvalidOperationException) { sent = -sent; } });
    Check(Frames(() => worker.IsCompleted) && sent == -me, "Send runs on the main thread and gives the sender its exception");
}), "two mods");
// A mod switched off while the main thread waits for its task: the wait still ends.
Check(OnMain(() => { var outer = MainThread.Enter(ao.Context); try { var t = (Task)at.GetMethod("Chain").Invoke(null, null); ao.Disabled = true; t.Wait(); } finally { MainThread.Leave(outer); ao.Disabled = false; } }), "waiting for a switched-off mod's task ends");
Check(OnMain(() => { KitCore.Guard(ao, "Test", () => throw new InvalidOperationException("in Start"), fatal: true); Check(ao.Disabled, "a fatal error switches the mod off at once"); }), "fatal");
Check(SynchronizationContext.Current == null && MainThread.Enter(bo.Context) == null, "off the main thread nothing is installed");

// ---- 10. The cache: mods whose names begin alike, and a library that changed ----
Check(File.Exists(Path.Combine(cache, Path.GetFileName(at.Assembly.Location))) && File.Exists(Path.Combine(cache, Path.GetFileName(bt.Assembly.Location))), "async-mod and async-mod.two both stay in the cache");
{
    var dir = Mod("async-mod", ("AsyncMod.cs", AsyncSource.Replace("CLASS", "AsyncMod") + "// changed"));
    var changed = CodeCompiler.Build("async-mod", dir, Sources(dir), new List<string>(), refs, cache, "stamp 1");
    Check(changed.Ok && !changed.FromCache && !File.Exists(at.Assembly.Location) && File.Exists(bt.Assembly.Location), "a new build drops the mod's old one, not async-mod.two's");
}
string Library(string folder, string version, string text)
{
    var dir = Path.Combine(root, folder);
    Directory.CreateDirectory(dir);
    var c = Microsoft.CodeAnalysis.CSharp.CSharpCompilation.Create("SharedLib",
        new[] { Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree.ParseText($"[assembly: System.Reflection.AssemblyVersion(\"{version}\")] public static class Shared {{ public static string Say() => \"{text}\"; }}") },
        refs.Skip(1).Select(p => Microsoft.CodeAnalysis.MetadataReference.CreateFromFile(p)),
        new Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions(Microsoft.CodeAnalysis.OutputKind.DynamicallyLinkedLibrary, deterministic: true));
    var path = Path.Combine(dir, "SharedLib.dll");
    using (var fs = File.Create(path)) Check(c.Emit(fs).Success, "the test library compiles");
    return path;
}
{
    var dir = Mod("lib-mod", ("Lib.cs", "public static class LibMod { public static string Say() => Shared.Say(); }"));
    var lib = Library("lib-mod/code", "1.0.0.0", "one");
    CodeCompiler.Result B() => CodeCompiler.Build("lib-mod", dir, Sources(dir), new List<string> { lib }, refs, cache, "stamp 1");
    var first = B();
    Check(first.Ok && !first.FromCache && B().FromCache, "a mod with a library compiles, then comes from the cache");
    Library("lib-mod/code", "1.0.0.0", "one, fixed");
    var rebuilt = B();
    Check(rebuilt.Ok && !rebuilt.FromCache, "a library that changed compiles the mod again");
    // Two mods with two versions of it: the higher one serves both.
    var dir2 = Mod("lib-mod2", ("Lib.cs", "public static class LibMod2 { public static string Say() => Shared.Say(); }"));
    var lib2 = Library("lib-mod2/code", "2.0.0.0", "two");
    var second = CodeCompiler.Build("lib-mod2", dir2, Sources(dir2), new List<string> { lib2 }, refs, cache, "stamp 1");
    var libs = new CodeLibraries(new[] { lib, lib2 });
    var ctx = new AssemblyLoadContext("libs");
    var a1 = libs.Load(lib, ctx, out var note1);
    var a2 = libs.Load(lib2, ctx, out var note2);
    Check(a1 == a2 && a1.GetName().Version == new Version(2, 0, 0, 0) && note1 != null && note2 == null, "the higher version of a library is loaded for both mods: " + note1);
    var s1 = (string)ctx.LoadFromAssemblyPath(rebuilt.Dll).GetType("LibMod").GetMethod("Say").Invoke(null, null);
    var s2 = (string)ctx.LoadFromAssemblyPath(second.Dll).GetType("LibMod2").GetMethod("Say").Invoke(null, null);
    Check(s1 == "two" && s2 == "two", $"both mods run with it: {s1}, {s2}");
    Check(libs.FileOf("sharedlib") == lib2 && libs.FileOf("Other") == null, "a library is found by its assembly name");
    // One that is loaded already (another loader's mod brought it) and at least as new serves too; an older one doesn't.
    var ctx2 = new AssemblyLoadContext("libs2");
    ctx2.LoadFromAssemblyPath(lib2);
    Check(new CodeLibraries(new[] { lib }).Load(lib, ctx2, out _).GetName().Version.Major == 2, "a newer one that is loaded already is used");
    var ctx3 = new AssemblyLoadContext("libs3");
    ctx3.LoadFromAssemblyPath(lib);
    try { new CodeLibraries(new[] { lib2 }).Load(lib2, ctx3, out _); Check(false, "an older one that is loaded already isn't used"); }
    catch (FileLoadException) { Check(true, "an older one that is loaded already isn't used"); }
}

// ---- 11. Text variables, keys, and saved data when another save is loaded ----
game.Vars["T.Code"] = "007"; game.Vars["T.Price"] = "1.50"; game.Vars["T.Yes"] = "true"; game.Vars["T.One"] = "1"; game.Vars["T.Word"] = "word"; game.Vars["T.Num"] = 1.5;
Check(Vars.Text("T.Code") == "007" && Vars.Text("T.Price") == "1.50" && Vars.Text("T.Num") == "1.5", "a text variable comes back as written");
Check(Vars.Int("T.Code") == 7 && Vars.Int("T.Price") == 2 && Vars.Number("T.Price") == 1.5 && Vars.Bool("T.Yes") && Vars.Bool("T.One") && Vars.Int("T.Word", 9) == 9 && !Vars.Bool("T.Word"), "a text that holds a number or a bool still reads as one");
Check(Vars.Untyped("12.5") is 12.5 && Vars.Untyped("true") is true && Vars.Untyped("abc") is "abc", "a value the game keeps as text for a number variable");
Check(KeyText.TryParse<TestKey>("5", out var k5) && k5 == TestKey.Digit5 && KeyText.TryParse<TestKey>(" left Ctrl", out var kl) && kl == TestKey.LeftCtrl && KeyText.TryParse<TestKey>("ctrl", out kl) && kl == TestKey.LeftCtrl && KeyText.TryParse<TestKey>("f8", out var kf) && kf == TestKey.F8, "keys as people write them");
Check(new[] { "12", "-1", "+2", "F8,LeftCtrl", "", " ", null, "NoSuch" }.All(k => !KeyText.TryParse<TestKey>(k, out _)), "a number or a list isn't a key");
{
    var (_, _, st) = LoadMod("saved-mod", "SavedMod", "public static class SavedMod { public static int Get() => Saved.Get(\"n\", 0); public static void Set(int n) => Saved.Set(\"n\", n); public static void Other() => Saved.Set(\"m\", 1); }");
    int Get() => (int)st.GetMethod("Get").Invoke(null, null);
    st.GetMethod("Set").Invoke(null, new object[] { 5 });
    Check(Get() == 5, "saved data reads back");
    game.Slots["saved-mod"] = "{\"n\":9}";   // another save's variables are in place; no event yet
    Check(Get() == 9, "another save's data is read as soon as the game holds it");
    game.Slots.Remove("saved-mod");          // a new game
    st.GetMethod("Other").Invoke(null, null);
    Check(!game.Slots["saved-mod"].Contains("\"n\""), "the old game's data isn't written into a new one: " + game.Slots["saved-mod"]);
}

if (!args.Contains("keep")) try { Directory.Delete(root, true); } catch { }
Console.WriteLine(failures == 0 ? $"All {checks} checks passed." : $"{failures} of {checks} checks FAILED.");
return failures == 0 ? 0 : 1;

enum TestKey { None, F8, LeftCtrl, Digit5, Other = 12 }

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

sealed class FakeInput : IInput
{
    static readonly HashSet<string> Known = new(StringComparer.OrdinalIgnoreCase) { "F1", "F2", "F8", "LeftCtrl" };
    public bool State(string key, int what) => false;
    public bool Exists(string key) => Known.Contains(key);
}

sealed class FakeWindow : IWindow { public bool IsFocused; public bool Focused => IsFocused; }

sealed class FakeUi : IUi
{
    public readonly List<string> Shown = new();
    public void Notice(string text, double seconds) => Shown.Add($"{text} {seconds}");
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
            var fenced = r.Fenced.Count > 0 ? $", {r.Fenced.Count} patch(es) fenced" : "";
            Console.WriteLine($"{(r.Ok ? "ok  " : "FAIL")} {Path.GetFileName(mod)} ({sources.Count} file(s), {r.Milliseconds} ms{fenced})");
            foreach (var n in r.Notes) Console.WriteLine("     note " + n);
            if (Environment.GetEnvironmentVariable("FENCED") == "1") foreach (var f in r.Fenced) Console.WriteLine("     fenced " + f);
            foreach (var e in r.Errors) Console.WriteLine("     " + e);
            foreach (var w in r.Warnings) Console.WriteLine("     warning " + w);
            if (!r.Ok) bad++;
        }
        try { Directory.Delete(cache, true); } catch { }
        return bad == 0 ? 0 : 1;
    }
}
