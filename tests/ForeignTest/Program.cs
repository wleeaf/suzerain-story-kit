using System.Reflection;
using System.Runtime.Loader;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Mono.Cecil;
using ModKit.Runtime;

/// <summary>
/// Checks for other loaders' mods (runtime/ForeignScan, ForeignWorld, ForeignRetarget) on assemblies compiled here:
/// a made-up "game" a mod was built against, the same game as an IL2CPP interop set (Il2Cpp-prefixed names, a type
/// moved to another assembly, a method gone), stand-ins for MelonLoader, BepInEx and StoryKit.Foreign, and mods.
/// </summary>
static class Program
{
    static int _passed, _failed;
    static string _dir;

    static void Ok(bool ok, string what)
    {
        if (ok) _passed++; else { _failed++; Console.WriteLine("FAIL: " + what); }
    }

    static int Main(string[] args)
    {
        _dir = Path.Combine(Path.GetTempPath(), "storykit-foreigntest-" + Environment.ProcessId);
        Directory.CreateDirectory(_dir);
        try
        {
            Classification();
            Retargeting();
            Scanning();
            Context();
            FailedPatches();
        }
        catch (Exception e) { _failed++; Console.WriteLine("FAIL: " + e); }
        finally
        {
            if (!args.Contains("keep")) try { Directory.Delete(_dir, true); } catch { }
            else Console.WriteLine("files: " + _dir);
        }
        Console.WriteLine(_failed == 0 ? $"All {_passed} checks passed." : $"{_passed} passed, {_failed} failed.");
        return _failed == 0 ? 0 : 1;
    }

    static readonly List<MetadataReference> Framework = ((AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") as string) ?? "")
        .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
        .Where(p => Path.GetFileName(p) is "System.Runtime.dll" or "System.Private.CoreLib.dll" or "netstandard.dll" or "System.Console.dll" or "System.Collections.dll")
        .Select(p => (MetadataReference)MetadataReference.CreateFromFile(p)).ToList();

    /// <summary>Compiles <paramref name="source"/> to <paramref name="folder"/>/<paramref name="name"/>.dll.</summary>
    static string Build(string folder, string name, string source, params string[] refs)
    {
        Directory.CreateDirectory(folder);
        var tree = CSharpSyntaxTree.ParseText(source);
        var c = CSharpCompilation.Create(name, new[] { tree }, Framework.Concat(refs.Select(r => MetadataReference.CreateFromFile(r))),
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, deterministic: true));
        var path = Path.Combine(folder, name + ".dll");
        var r = c.Emit(path);
        if (!r.Success) throw new Exception($"{name} didn't compile: " + string.Join("\n", r.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error)));
        return path;
    }

    static string _melon, _bepCore, _bepIl2Cpp, _bep5, _preloader;

    static void Classification()
    {
        var fakes = Path.Combine(_dir, "loaders");
        _melon = Build(fakes, "MelonLoader", """
            [assembly: System.Reflection.AssemblyVersion("0.7.3.0")]
            namespace MelonLoader {
              public class MelonMod {}
              [System.AttributeUsage(System.AttributeTargets.Assembly)]
              public class MelonInfoAttribute : System.Attribute { public MelonInfoAttribute(System.Type t, string name, string version, string author, string link = null) {} }
              [System.AttributeUsage(System.AttributeTargets.Assembly, AllowMultiple = true)]
              public class MelonGameAttribute : System.Attribute { public MelonGameAttribute(string dev = null, string name = null) {} }
            }
            """);
        _bepCore = Build(fakes, "BepInEx.Core", """
            [assembly: System.Reflection.AssemblyVersion("6.0.0.0")]
            namespace BepInEx {
              [System.AttributeUsage(System.AttributeTargets.Class)]
              public class BepInPlugin : System.Attribute { public BepInPlugin(string guid, string name, string version) {} }
            }
            """);
        _bepIl2Cpp = Build(fakes, "BepInEx.Unity.IL2CPP", """
            [assembly: System.Reflection.AssemblyVersion("6.0.0.0")]
            namespace BepInEx.Unity.IL2CPP { public abstract class BasePlugin { public abstract void Load(); } }
            """, _bepCore);
        var five = Path.Combine(_dir, "bep5");
        _bep5 = Build(five, "BepInEx", """
            namespace BepInEx {
              [System.AttributeUsage(System.AttributeTargets.Class)]
              public class BepInPlugin : System.Attribute { public BepInPlugin(string guid, string name, string version) {} }
              public class BaseUnityPlugin {}
            }
            """);
        _preloader = Build(fakes, "BepInEx.Preloader.Core", "namespace BepInEx.Preloader.Core.Patching { public abstract class BasePatcher {} }");

        var mods = Path.Combine(_dir, "classify");
        var ml = Build(mods, "SomeMelon", """
            [assembly: MelonLoader.MelonInfo(typeof(M.Main), "Some Melon", "1.0.0", "someone")]
            [assembly: MelonLoader.MelonGame("Torpor Games", "Suzerain")]
            namespace M { public class Main : MelonLoader.MelonMod {} }
            """, _melon);
        var bep = Build(mods, "SomePlugin", """
            namespace P {
              [BepInEx.BepInPlugin("com.someone.plugin", "Some Plugin", "1.0.0")]
              public class Plugin : BepInEx.Unity.IL2CPP.BasePlugin { public override void Load() {} }
            }
            """, _bepCore, _bepIl2Cpp);
        var b5 = Build(mods, "OldPlugin", """
            namespace P { [BepInEx.BepInPlugin("com.someone.old", "Old", "1.0.0")] public class Plugin : BepInEx.BaseUnityPlugin {} }
            """, _bep5);
        var patcher = Build(mods, "SomePatcher", "namespace X { public class P : BepInEx.Preloader.Core.Patching.BasePatcher {} }", _preloader);
        var lib = Build(mods, "SomeLibrary", "namespace L { public static class Util { public static int One() => 1; } }");
        var native = Path.Combine(mods, "native.dll");
        File.WriteAllBytes(native, new byte[] { 0x4D, 0x5A, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xFF, 0xFF, 0, 0 });

        Ok(ForeignWorld.Classify(ml) == "melonloader", "a MelonInfo assembly is a MelonLoader mod: " + ForeignWorld.Classify(ml));
        Ok(ForeignWorld.Classify(bep) == "bepinex", "a BepInPlugin class on BepInEx 6 IL2CPP is a BepInEx plugin: " + ForeignWorld.Classify(bep));
        Ok(ForeignWorld.Classify(b5) == "bepinex5", "a BepInPlugin on BepInEx 5 (assembly BepInEx) can't run on IL2CPP: " + ForeignWorld.Classify(b5));
        Ok(ForeignWorld.Classify(patcher) == "patcher", "a preloader patcher: " + ForeignWorld.Classify(patcher));
        Ok(ForeignWorld.Classify(lib) == "library", "anything else managed is a library: " + ForeignWorld.Classify(lib));
        Ok(ForeignWorld.Classify(native) == "native" || ForeignWorld.Classify(native) == "unreadable", "a native DLL isn't managed: " + ForeignWorld.Classify(native));
        Ok(ForeignWorld.ReadName(native) == null && ForeignWorld.ReadName(ml)?.Name == "SomeMelon", "assembly names read without loading");
    }

    static void Retargeting()
    {
        // The game as the mod's author compiled against it (names without the interop's prefixes), version 2.
        var original = Path.Combine(_dir, "original");
        var game = Build(original, "GameData", """
            [assembly: System.Reflection.AssemblyVersion("2.0.0.0")]
            namespace Game.Data {
              public class Thing {
                public static int Foo() => 1;
                public static int Gone() => 2;
                public static int Take(Mode m) => (int)m;
                public enum Mode { A, B }
                public class Inner { public static int I() => 5; }
              }
              [System.AttributeUsage(System.AttributeTargets.All)]
              public class MarkAttribute : System.Attribute { public MarkAttribute(System.Type t, Thing.Mode m) {} }
            }
            namespace Game.Moved { public class Mover { public static int M() => 4; } }
            public class GlobalThing { public static int X() => 3; }
            """);
        // The same game as an interop set: an Il2Cpp prefix on the assembly and namespaces, global types in Il2Cpp,
        // Mover in another assembly, Thing.Gone stripped, version 1.
        var interop = Path.Combine(_dir, "Interop");
        var il2 = Build(interop, "Il2CppGameData", """
            [assembly: System.Reflection.AssemblyVersion("1.0.0.0")]
            namespace Il2CppGame.Data {
              public class Thing {
                public static int Foo() => 10;
                public static int Take(Mode m) => 100 + (int)m;
                public enum Mode { A, B }
                public class Inner { public static int I() => 50; }
              }
              [System.AttributeUsage(System.AttributeTargets.All)]
              public class MarkAttribute : System.Attribute { public MarkAttribute(System.Type t, Thing.Mode m) { Seen = t.FullName + "/" + m; } public string Seen; }
            }
            namespace Il2Cpp { public class GlobalThing { public static int X() => 30; } }
            """);
        Build(interop, "Il2CppOther", """
            namespace Il2CppGame.Moved { public class Mover { public static int M() => 40; } }
            """);
        var compat = Path.Combine(_dir, "compat");
        var foreignStub = Build(compat, "StoryKit.Foreign", """
            [assembly: System.Reflection.AssemblyVersion("1.0.0.0")]
            namespace StoryKit.Foreign {
              public static class ForeignPaths { public static string AssemblyLocation(System.Reflection.Assembly a) => "where the mod was found"; }
              [System.AttributeUsage(System.AttributeTargets.Assembly, AllowMultiple = true)]
              public sealed class ForeignTypeMapAttribute : System.Attribute { public ForeignTypeMapAttribute(string from, string to) {} }
            }
            """);
        // A game type the old game had and this one doesn't, and a stand-in that supplies a replacement (R5).
        var oldGame = Build(original, "OldDialogue", """
            namespace Il2CppOld.Legacy { public class Entry { public static string Id() => "old"; public string Text; } }
            """);
        Build(compat, "Facade", """
            [assembly: StoryKit.Foreign.ForeignTypeMap("Il2CppOld.Legacy.Entry", "Facade.Legacy.EntryStub")]
            namespace Facade.Legacy { public class EntryStub { public static string Id() => "stub"; public string Text; } }
            """, foreignStub);
        File.Copy(_melon, Path.Combine(compat, "MelonLoader.dll"), true);

        var mods = Path.Combine(_dir, "StoryMods", "SomeMod", "Mods");
        var mod = Build(mods, "SomeMod", """
            [assembly: MelonLoader.MelonInfo(typeof(SomeMod.Main), "Some Mod", "1.0.0", "someone")]
            namespace SomeMod {
              [Game.Data.Mark(typeof(Game.Data.Thing.Inner), Game.Data.Thing.Mode.B)]
              public class Main : MelonLoader.MelonMod {
                public static string Run() =>
                  Game.Data.Thing.Foo() + "/" + GlobalThing.X() + "/" + Game.Moved.Mover.M() + "/" + Game.Data.Thing.Inner.I() + "/" + typeof(Main).Assembly.Location;
                public static int UsesGone() => Game.Data.Thing.Gone();
                // Types inside signatures: a field, a return type's generic argument, parameters (R3).
                public static Game.Data.Thing Field;
                public static System.Collections.Generic.List<Game.Data.Thing> Sig(Game.Data.Thing.Mode m, GlobalThing g) => null;
                public static int Take() => Game.Data.Thing.Take(Game.Data.Thing.Mode.B);
                public static string Legacy() { var e = new Il2CppOld.Legacy.Entry(); e.Text = "x"; return Il2CppOld.Legacy.Entry.Id() + e.Text; }
                public static string Mark() => ((Game.Data.MarkAttribute)System.Attribute.GetCustomAttribute(typeof(Main), typeof(Game.Data.MarkAttribute))) is var m && m != null ? "found" : "none";
              }
            }
            """, game, oldGame, _melon);
        var plain = Build(mods, "PlainLib", "namespace L { public static class U { public static int One() => 1; } }");

        var world = new ForeignWorld();
        world.AddDir(interop, ForeignWorld.Kinds.Interop);
        world.AddDir(compat, ForeignWorld.Kinds.Compat);
        foreach (var p in ((AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") as string) ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
            world.AddFile(p, ForeignWorld.Kinds.Framework);
        world.AddFile(mod, ForeignWorld.Kinds.Library);

        Ok(world.Find("Il2CppGameData")?.Kind == ForeignWorld.Kinds.Interop, "the interop set is indexed by name");
        Ok(world.FindType("Il2CppGame.Moved.Mover")?.Name == "Il2CppOther", "types are found by full name across the set");
        Ok(world.Mapped("Il2CppOld.Legacy.Entry") is { } map && map.asm.Name == "Facade" && map.name == "EntryStub", "a stand-in's ForeignTypeMap is read from its file");
        // R2: names the kit provides never load from StoryMods, even when the kit's copy is missing.
        Ok(world.ProvidedBy("MelonLoader")?.Contains("Story Kit") == true, "a MelonLoader.dll under StoryMods: the stand-in is used");
        Ok(world.ProvidedBy("SuzerainModdingKit") != null && world.ProvidedBy("Newtonsoft.Json") == null && world.ProvidedBy("SomeMod") == null,
            "SuzerainModdingKit is never a player's copy, even with no stand-in installed; other libraries load");
        Ok(world.ProvidedBy("Il2CppGameData") == "provided by the game", "the game's assemblies aren't replaced");

        var outDir = Path.Combine(_dir, "cache");
        Directory.CreateDirectory(outDir);
        var output = Path.Combine(outDir, "SomeMod.x.dll");
        RetargetResult r;
        using (var rt = new ForeignRetarget(world)) r = rt.Run(mod, output);
        Ok(r.Changed && File.Exists(output), "a mod built against the original names is rewritten");
        var missing = string.Join("\n", r.MissingLines());
        Ok(missing.Contains("Gone") && missing.Contains("UsesGone"), "preflight: the stripped method and what uses it: " + missing);
        Ok(!missing.Contains("Entry") && !missing.Contains("Take"), "mapped and signature types aren't missing: " + missing);
        Ok(!missing.Contains("Foo") && !missing.Contains("Mover") && !missing.Contains("GlobalThing") && !missing.Contains("Inner"), "nothing else is missing: " + missing);

        using (var md = ModuleDefinition.ReadModule(output))
        {
            var refs = md.AssemblyReferences.Select(a => a.Name).ToList();
            Ok(refs.Contains("Il2CppGameData") && refs.Contains("Il2CppOther") && !refs.Contains("GameData"), "references move to the interop assemblies: " + string.Join(", ", refs));
            Ok(md.AssemblyReferences.First(a => a.Name == "Il2CppGameData").Version == new Version(1, 0, 0, 0), "a reference newer than the interop is pinned to its version");
            Ok(refs.Contains("StoryKit.Foreign"), "Assembly.Location goes through StoryKit.Foreign");
            var types = md.GetTypeReferences().Select(t => t.FullName).ToList();
            Ok(types.Contains("Il2CppGame.Data.Thing") && types.Contains("Il2Cpp.GlobalThing") && types.Contains("Il2CppGame.Moved.Mover") && types.Contains("Il2CppGame.Data.Thing/Inner"),
                "type references: the Il2Cpp namespace, the global Il2Cpp namespace, a moved type, a nested type: " + string.Join(", ", types.Where(t => t.Contains("Il2Cpp"))));
        }

        // It runs: every call binds to the interop set; the stripped one fails on its own.
        var alc = new AssemblyLoadContext("foreigntest", true);
        alc.Resolving += (ctx, name) =>
        {
            foreach (var d in new[] { interop, compat })
            {
                var p = Path.Combine(d, name.Name + ".dll");
                if (File.Exists(p)) return ctx.LoadFromAssemblyPath(p);
            }
            return null;
        };
        try
        {
            var asm = alc.LoadFromAssemblyPath(output);
            var main = asm.GetType("SomeMod.Main");
            var run = (string)main.GetMethod("Run").Invoke(null, null);
            Ok(run == "10/30/40/50/where the mod was found", "the rewritten mod runs on the interop set: " + run);
            string gone;
            try { main.GetMethod("UsesGone").Invoke(null, null); gone = "ran"; }
            catch (TargetInvocationException e) { gone = e.InnerException?.GetType().Name; }
            Ok(gone == "MissingMethodException", "the stripped method fails only where it's used: " + gone);
            Ok(main.GetField("Field").FieldType.FullName == "Il2CppGame.Data.Thing" && main.GetField("Field").FieldType.Assembly.GetName().Name == "Il2CppGameData",
                "a field's type is retargeted: " + main.GetField("Field").FieldType.AssemblyQualifiedName);
            var sig = main.GetMethod("Sig");
            Ok(sig.ReturnType.GetGenericArguments()[0].FullName == "Il2CppGame.Data.Thing" && sig.GetParameters()[0].ParameterType.FullName == "Il2CppGame.Data.Thing+Mode"
                && sig.GetParameters()[1].ParameterType.FullName == "Il2Cpp.GlobalThing", "generic arguments and parameter types in signatures are retargeted: " + sig);
            Ok((int)main.GetMethod("Take").Invoke(null, null) == 101, "a call whose signature has a nested type binds to the interop's method");
            Ok((string)main.GetMethod("Legacy").Invoke(null, null) == "stubx", "a type the game lost runs on the stand-in's replacement (ForeignTypeMap)");
            var mark = main.GetCustomAttributesData().FirstOrDefault(a => a.AttributeType.Name == "MarkAttribute");
            Ok(mark != null && (mark.ConstructorArguments[0].Value as Type)?.FullName == "Il2CppGame.Data.Thing+Inner" && mark.AttributeType.Assembly.GetName().Name == "Il2CppGameData",
                "attribute arguments (a type, an enum) are retargeted too: " + mark?.ConstructorArguments[0].Value);
        }
        finally { alc.Unload(); }

        var plainOut = Path.Combine(outDir, "PlainLib.x.dll");
        RetargetResult pr;
        using (var rt = new ForeignRetarget(world)) pr = rt.Run(plain, plainOut);
        Ok(!pr.Changed && !File.Exists(plainOut) && !pr.MissingLines().Any(), "a DLL that needs no change isn't copied");

        var k1 = ForeignRetarget.CacheKey(mod, "stamp a");
        Ok(k1 == ForeignRetarget.CacheKey(mod, "stamp a") && k1 != ForeignRetarget.CacheKey(mod, "stamp b") && k1 != ForeignRetarget.CacheKey(plain, "stamp a"),
            "the cache key follows the file and the stamp (kit, interop, stand-ins)");
    }

    /// <summary>R4: the current mod while a fence runs one of its calls, and for code outside those calls.</summary>
    static void Context()
    {
        StoryKit.Foreign.ForeignHost.StoryMods = Path.Combine(_dir, "ctx", "StoryMods");
        var asm = typeof(Program).Assembly;
        StoryKit.Foreign.ForeignHost.Register(new StoryKit.Foreign.ForeignModule
        {
            Original = Path.Combine(StoryKit.Foreign.ForeignHost.StoryMods, "Some Mod", "Mods", "SomeMod.dll"), Loaded = asm.Location,
            Root = Path.Combine(StoryKit.Foreign.ForeignHost.StoryMods, "Some Mod"), Kind = "melonloader", Assembly = asm, Name = "Some Mod", Version = "1.2.0",
        });
        var log = new NullLog();
        var fence = new StoryKit.Foreign.Fence("Some Mod", log, asm);
        StoryKit.Foreign.ForeignHost.SetFence(asm, fence);
        Ok(StoryKit.Foreign.ForeignHost.Current == null, "no current mod outside a call");
        string seen = null, inner = null, after = null;
        fence.Run("OnInitializeMelon", () =>
        {
            var c = StoryKit.Foreign.ForeignHost.Current;
            seen = $"{c?.Name} {c?.Version} {c?.Where} {Path.GetFileName(c?.Root)}";
            var other = new StoryKit.Foreign.Fence("Other", log, typeof(Mono.Cecil.AssemblyDefinition).Assembly);
            other.Run("OnUpdate", () => inner = StoryKit.Foreign.ForeignHost.Current?.ToString());
            after = StoryKit.Foreign.ForeignHost.Current?.ToString();
        });
        Ok(seen == "Some Mod 1.2.0 OnInitializeMelon Some Mod", "the current mod, its version, the callback and its folder: " + seen);
        Ok(inner == "Other (OnUpdate)" && after == "Some Mod (OnInitializeMelon)", "a nested call is its own mod's, and the outer one comes back: " + inner + " / " + after);
        fence.Run("OnUpdate", () => throw new InvalidOperationException("boom"));
        Ok(StoryKit.Foreign.ForeignHost.Current == null && fence.Errors == 1, "after a call that threw, no mod is current");
        var ctx = StoryKit.Foreign.ForeignHost.ContextOf(asm);
        Ok(ctx?.Name == "Some Mod" && ctx.Folder.EndsWith("Mods") && ctx.DataDir(false).Replace('\\', '/').EndsWith(".code/foreign-data/Some Mod"),
            "outside a call, the mod is found by its assembly; its data folder: " + ctx?.DataDir(false));
        StoryKit.Foreign.ForeignCoroutines.Start(Steps(), fence);
        Ok(_stepSeen?.StartsWith("Some Mod (coroutine ") == true, "a coroutine step runs as its mod: " + _stepSeen);
    }

    /// <summary>Two mods patch one method; the first one's patch fails and it catches the exception itself. Without
    /// the guard HarmonyX keeps the broken patch and the second mod's patch fails too; with it the second one works.</summary>
    static void FailedPatches()
    {
        var harmony = typeof(HarmonyLib.Harmony).Assembly.Location;
        string ModA(string ns, string target, string bad) => $$"""
            using System.Collections.Generic;
            using HarmonyLib;
            namespace {{ns}} {
              public static class Entry {
                public static string Init() {
                  var h = new Harmony("{{ns}}.a");
                  h.Patch(AccessTools.Method("PatchTarget:Kept"), prefix: new HarmonyMethod(typeof(Good), nameof(Good.Prefix)));
                  try { h.Patch(AccessTools.Method("PatchTarget:{{target}}"), {{bad}}); return "patched"; }
                  catch (System.Exception e) { return "caught " + e.GetType().Name; }
                }
              }
              public static class Good { public static void Prefix(ref string s) { s = s + "+A"; } }
              public static class Bad {
                public static IEnumerable<CodeInstruction> Transpiler(IEnumerable<CodeInstruction> code) { throw new System.InvalidOperationException("this transpiler is broken"); }
                public static void Prefix(string noSuchParameter) { }
              }
            }
            """;
        string ModB(string ns, string target) => $$"""
            using HarmonyLib;
            namespace {{ns}} {
              public static class Entry {
                public static string Init() {
                  try {
                    var h = new Harmony("{{ns}}.b");
                    h.Patch(AccessTools.Method("PatchTarget:{{target}}"), postfix: new HarmonyMethod(typeof(Entry), nameof(Postfix)));
                    h.Patch(AccessTools.Method("PatchTarget:Kept"), postfix: new HarmonyMethod(typeof(Entry), nameof(Postfix)));
                    return "patched";
                  }
                  catch (System.Exception e) { return "failed " + e.GetType().Name + ": " + e.Message; }
                }
                public static void Postfix(ref string __result) { __result += "+B"; }
              }
            }
            """;
        var folder = Path.Combine(_dir, "patching");
        (string result, LogBook log) Run(string name, string source)
        {
            var asm = Assembly.LoadFrom(Build(folder, name, source, harmony));
            var log = new LogBook();
            var fence = new StoryKit.Foreign.Fence(name, log, asm);
            StoryKit.Foreign.ForeignHost.SetFence(asm, fence);
            string result = null;
            fence.Run("OnInitializeMelon", () => result = (string)asm.GetType(name + ".Entry").GetMethod("Init").Invoke(null, null));
            return (result, log);
        }
        string Owners(string method)
        {
            var i = HarmonyLib.Harmony.GetPatchInfo(typeof(PatchTarget).GetMethod(method));
            return i == null ? "" : string.Join(",", i.Prefixes.Concat(i.Postfixes).Concat(i.Transpilers).Select(p => p.owner).OrderBy(o => o));
        }

        // Without the guard: the problem this is about.
        var a0 = Run("CtlA", ModA("CtlA", "Said", "transpiler: new HarmonyMethod(typeof(Bad), nameof(Bad.Transpiler))"));
        var b0 = Run("CtlB", ModB("CtlB", "Said"));
        Ok(a0.result == "caught HarmonyException" && b0.result.StartsWith("failed"),
            "without the guard a failed patch the mod caught breaks the next mod's patch of the method: " + a0.result + " / " + b0.result);

        Ok(StoryKit.Foreign.PatchGuard.Install(out var error), "the guard installs: " + error);
        foreach (var (target, bad, what) in new[]
        {
            ("Say", "transpiler: new HarmonyMethod(typeof(Bad), nameof(Bad.Transpiler))", "a transpiler that throws"),
            ("Tell", "prefix: new HarmonyMethod(typeof(Bad), nameof(Bad.Prefix))", "a prefix with a parameter the method doesn't have"),
        })
        {
            int before = StoryKit.Foreign.PatchGuard.TakenBack;
            var a = Run("ModA" + target, ModA("ModA" + target, target, bad));
            var b = Run("ModB" + target, ModB("ModB" + target, target));
            Ok(a.result.StartsWith("caught") && b.result == "patched", $"{what}: the first mod's patch fails and it catches it; the second mod's patch of the same method works: {a.result} / {b.result}");
            Ok(Owners(target) == $"ModB{target}.b", $"{what}: only the second mod's patch is in HarmonyX's record of the method: " + Owners(target));
            Ok(PatchTarget.Say("x") == "x+B" || target != "Say", "the method runs with the second mod's patch: " + PatchTarget.Say("x"));
            Ok(target != "Tell" || PatchTarget.Tell("x") == "x+B", "the method runs with the second mod's patch: " + PatchTarget.Tell("x"));
            Ok(StoryKit.Foreign.PatchGuard.TakenBack == before + 1, $"{what}: one patch taken back");
            Ok(a.log.Warnings.Any(w => w.Contains($"PatchTarget.{target}") && w.Contains("taken back")), $"{what}: the first mod's log says which patch was taken back: " + string.Join(" | ", a.log.Warnings));
            Ok(!a.log.Errors.Any() && a.log.Warnings.Count == 1, $"{what}: one warning, no error (the mod caught it)");
        }
        // A method with patches that worked keeps them when a later one fails.
        // (Three A prefixes: CtlA, ModASay, ModATell; two B postfixes: CtlB failed before it got to Kept.)
        Ok(PatchTarget.Kept("k") == "k+A+A+A+B+B", "a method keeps the patches it had: " + PatchTarget.Kept("k"));
        var c = Run("ModC", """
            using HarmonyLib;
            namespace ModC {
              public static class Entry {
                public static string Init() {
                  new Harmony("ModC.c").Patch(AccessTools.Method("PatchTarget:Kept"), prefix: new HarmonyMethod(typeof(Entry), nameof(Prefix)));
                  return "patched";
                }
                public static void Prefix(int nope) { }
              }
            }
            """);
        Ok(c.result == null && c.log.Errors.Count == 1 && c.log.Warnings.Count == 1, "a mod that doesn't catch it: the fence logs the error, the guard takes the patch back");
        Ok(PatchTarget.Kept("k") == "k+A+A+A+B+B" && !Owners("Kept").Contains("ModC"), "and the method keeps the patches it had: " + PatchTarget.Kept("k") + " " + Owners("Kept"));
    }

    sealed class LogBook : StoryKit.Foreign.IForeignLog
    {
        public readonly List<string> Warnings = new(), Errors = new();
        public void Msg(string m) { }
        public void Warning(string m) => Warnings.Add(m);
        public void Error(string m) => Errors.Add(m);
    }

    static string _stepSeen;
    static System.Collections.IEnumerator Steps()
    {
        _stepSeen = StoryKit.Foreign.ForeignHost.Current?.ToString();
        yield break;
    }

    sealed class NullLog : StoryKit.Foreign.IForeignLog
    {
        public void Msg(string m) { }
        public void Warning(string m) { }
        public void Error(string m) { }
    }

    static void Scanning()
    {
        var sm = Path.Combine(_dir, "scan", "StoryMods");
        string Put(string rel, string source = null)
        {
            var path = Path.Combine(sm, rel);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            if (source == null) File.Copy(Path.Combine(_dir, "classify", "SomeLibrary.dll"), path, true);
            else File.Copy(source, path, true);
            return path;
        }
        var melon = Path.Combine(_dir, "classify", "SomeMelon.dll");
        var plugin = Path.Combine(_dir, "classify", "SomePlugin.dll");
        Directory.CreateDirectory(Path.Combine(sm, "zille-war", "code"));
        File.WriteAllText(Path.Combine(sm, "zille-war", "mod.json"), "{}");
        Put("zille-war/code/Story.dll");
        var unbound = Put("SuzerainUnbound-v1.9/SuzerainUnbound/SuzerainUnbound.dll", plugin);
        var lib = Put("SuzerainUnbound-v1.9/SuzerainUnbound/Newtonsoft.Json.dll");
        var mds = Put("MoreDecreeSlots/Mods/MoreDecreeSlots.dll", melon);
        var userLib = Put("MoreDecreeSlots/UserLibs/Helper.dll");
        var loose = Put("SkipSplash.dll", melon);
        var packed = Put("Pack/BepInEx/plugins/P/P.dll", plugin);
        Put("Pack/BepInEx/core/BepInEx.Core.dll");
        Put("Pack/BepInEx/patchers/Patch.dll");
        Put("MelonLoader/net6/MelonLoader.dll");
        Put(".code/foreign/SomeMod.0123.dll", melon);
        Put("UserData/Thing.dll");
        var nat = Path.Combine(sm, "Speech", "UserLibs", "native.dll");
        Directory.CreateDirectory(Path.GetDirectoryName(nat));
        File.Copy(Path.Combine(_dir, "classify", "native.dll"), nat, true);

        var notes = new List<string>();
        var found = ForeignScan.Find(sm, notes);
        var by = found.ToDictionary(f => f.Path);
        Ok(found.Count == 7, "every mod DLL outside story mods, loaders' and caches' folders: " + string.Join(" | ", found.Select(f => ForeignScan.Rel(sm, f.Path))));
        Ok(by.TryGetValue(unbound, out var u) && u.Kind == "bepinex" && u.Root == Path.Combine(sm, "SuzerainUnbound-v1.9"), "a release unzipped as it ships: its top folder is the root");
        Ok(by.TryGetValue(lib, out var l) && l.Kind == "library" && l.Name == "SomeLibrary", "a library next to a plugin");
        Ok(by.TryGetValue(mds, out var m) && m.Kind == "melonloader" && m.Root == Path.Combine(sm, "MoreDecreeSlots"), "a MelonLoader layout (Mods/): the folder holding Mods is the root");
        Ok(by.TryGetValue(userLib, out var ul) && ul.Root == Path.Combine(sm, "MoreDecreeSlots"), "UserLibs belong to the same root");
        Ok(by.TryGetValue(loose, out var lo) && lo.Root == sm, "a loose DLL: StoryMods is its root");
        Ok(by.TryGetValue(packed, out var pk) && pk.Root == Path.Combine(sm, "Pack"), "a BepInEx layout: the folder holding BepInEx is the root");
        Ok(by.TryGetValue(nat, out var n) && n.Kind == "native", "a native DLL is found for the native resolver");
        Ok(!found.Any(f => f.Path.Contains("zille-war") || f.Path.Contains(".code") || f.Path.Contains("MelonLoader" + Path.DirectorySeparatorChar) || f.Path.Contains("core") || f.Path.Contains("UserData")),
            "story mods, the kit's cache, loader installs and BepInEx's own folders are left alone");
        Ok(notes.Any(x => x.Contains("patchers")) && notes.Any(x => x.Contains("MelonLoader")), "patchers and a copied MelonLoader are reported: " + string.Join(" | ", notes));
        Ok(ForeignScan.RootOf(sm, Path.Combine(sm, "BepInEx", "plugins", "x.dll")) == sm && ForeignScan.RootOf(sm, Path.Combine(sm, "Mods", "x.dll")) == sm,
            "BepInEx/ or Mods/ straight under StoryMods: StoryMods is the root");
    }
}

public static class PatchTarget
{
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    public static string Said(string s) => s;
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    public static string Say(string s) => s;
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    public static string Tell(string s) => s;
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    public static string Kept(string s) => s;
}
