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
            Adapters();
            Coroutines();
            Async();
            CacheCleanup();
            BepInExConfig();
            BepInExDependencies();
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

    /// <summary>A mod written against a game type 4.0 replaced: its Harmony patch takes the stand-in type
    /// (ForeignAdapter), its reflection finds the game's method, and its [HarmonyPatch] argument types are retargeted.</summary>
    static void Adapters()
    {
        var harmony = typeof(HarmonyLib.Harmony).Assembly.Location;
        var self = typeof(Program).Assembly.Location; // StoryKit.Foreign is compiled into this test
        var root = Path.Combine(_dir, "adapters");
        // The game now: a handler whose line method takes a Line.
        var game = Build(Path.Combine(root, "Interop"), "Il2CppGameFlow", """
            namespace Il2Cpp {
              public class Line { public string Speaker; public string Text; }
              public class Handler {
                public static System.Collections.Generic.List<string> Seen = new();
                [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
                public virtual void OnLine(Line line) { Seen.Add("game:" + line.Text); }
                [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
                public static int Count(Line a, Line b) => 2;
              }
            }
            """);
        // The stand-in for the old type, made from a Line.
        var legacy = Build(Path.Combine(root, "compat"), "TestLegacy", """
            [assembly: StoryKit.Foreign.ForeignTypeMap("Il2CppOld.Dialogue.Subtitle", "TestLegacy.Subtitle")]
            [assembly: StoryKit.Foreign.ForeignAdapter(typeof(TestLegacy.Subtitle), "Il2Cpp.Line", nameof(TestLegacy.Subtitle.From))]
            namespace TestLegacy {
              public class Subtitle {
                public string text { get; set; }
                public string speaker { get; set; }
                public static Subtitle From(Il2Cpp.Line l) => l == null ? null : new Subtitle { text = l.Text, speaker = l.Speaker };
              }
            }
            """, self, game);
        // A mod as the retargeter leaves it (its old type already pointed at the stand-in).
        var mod = Build(Path.Combine(root, "mods"), "AdaptMod", """
            using HarmonyLib;
            namespace AdaptMod {
              [HarmonyPatch(typeof(Il2Cpp.Handler), nameof(Il2Cpp.Handler.OnLine))]
              internal static class ByAttribute {
                public static void Postfix(TestLegacy.Subtitle subtitle, Il2Cpp.Handler __instance) => Il2Cpp.Handler.Seen.Add($"attr:{subtitle?.speaker}:{subtitle?.text}:{__instance != null}");
              }
              internal static class Manual {
                static bool Prefix(TestLegacy.Subtitle line) { Il2Cpp.Handler.Seen.Add("manual:" + line?.text); return true; }
                public static string Apply(Harmony h) {
                  var m = StoryKit.Foreign.ForeignReflection.GetMethod(typeof(Il2Cpp.Handler), "OnLine", System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance, null, new[] { typeof(TestLegacy.Subtitle) }, null);
                  if (m == null) return "not found";
                  h.Patch(m, prefix: new HarmonyMethod(typeof(Manual), nameof(Prefix)));
                  return m.Name + "(" + m.GetParameters()[0].ParameterType.Name + ") " + m.ReturnType.Name;
                }
              }
              public static class Ambiguous { public static void Postfix(TestLegacy.Subtitle s) { } }
            }
            """, harmony, legacy, game, self);
        var paths = new Dictionary<string, string> { ["Il2CppGameFlow"] = game, ["TestLegacy"] = legacy, ["AdaptMod"] = mod };
        AssemblyLoadContext.Default.Resolving += (ctx, name) => paths.TryGetValue(name.Name ?? "", out var p) ? ctx.LoadFromAssemblyPath(p) : null;
        var gameAsm = AssemblyLoadContext.Default.LoadFromAssemblyPath(game);
        var modAsm = AssemblyLoadContext.Default.LoadFromAssemblyPath(mod);
        var log = new LogBook();
        StoryKit.Foreign.ForeignHost.SetFence(modAsm, new StoryKit.Foreign.Fence("AdaptMod", log, modAsm));

        var handlerT = gameAsm.GetType("Il2Cpp.Handler");
        var lineT = gameAsm.GetType("Il2Cpp.Line");
        var seen = (List<string>)handlerT.GetField("Seen").GetValue(null);
        object NewLine(string speaker, string text) { var l = Activator.CreateInstance(lineT); lineT.GetField("Speaker").SetValue(l, speaker); lineT.GetField("Text").SetValue(l, text); return l; }
        var onLine = handlerT.GetMethod("OnLine");
        var handler = Activator.CreateInstance(handlerT);

        var h = new HarmonyLib.Harmony("adaptmod");
        string attrResult;
        try { h.PatchAll(modAsm); attrResult = "patched"; } catch (Exception e) { attrResult = e.GetBaseException().Message; }
        Ok(attrResult == "patched", "a [HarmonyPatch] postfix taking the stand-in type patches the game method: " + attrResult);
        var applied = (string)modAsm.GetType("AdaptMod.Manual").GetMethod("Apply").Invoke(null, new object[] { h });
        Ok(applied == "OnLine(Line) Void", "reflection asking for OnLine(Subtitle) finds OnLine(Line): " + applied);
        onLine.Invoke(handler, new[] { NewLine("Narrator", "hello") });
        Ok(string.Join(" ", seen) == "manual:hello game:hello attr:Narrator:hello:True",
            "the patches get the stand-in made from the game's line (by a renamed parameter too), and __instance as before: " + string.Join(" ", seen));
        var wrappers = StoryKit.Foreign.ForeignAdapters.WrappersOf(modAsm.GetType("AdaptMod.ByAttribute").GetMethod("Postfix"));
        Ok(wrappers.Count == 1 && wrappers[0].DeclaringType.Assembly != modAsm && StoryKit.Foreign.ForeignAdapters.OriginalOf(wrappers[0]) == modAsm.GetType("AdaptMod.ByAttribute").GetMethod("Postfix"),
            "Harmony is given a wrapper, which leads back to the mod's method");
        Ok(log.Messages.Any(m => m.Contains("ByAttribute.Postfix") && m.Contains("Subtitle subtitle from Line line")) && log.Messages.Any(m => m.Contains("Subtitle line from Line line")),
            "the mod's log says which patches take what: " + string.Join(" | ", log.Messages));

        int before = StoryKit.Foreign.PatchGuard.TakenBack;
        string amb;
        try { h.Patch(handlerT.GetMethod("Count"), postfix: new HarmonyLib.HarmonyMethod(modAsm.GetType("AdaptMod.Ambiguous").GetMethod("Postfix"))); amb = "patched"; }
        catch (Exception e) { amb = e.GetType().Name; }
        Ok(amb != "patched" && StoryKit.Foreign.PatchGuard.TakenBack == before + 1 && (int)handlerT.GetMethod("Count").Invoke(null, new[] { NewLine("a", "b"), NewLine("c", "d") }) == 2,
            "two game parameters it could be: not adapted; Harmony's failure is taken back: " + amb);

        // What Harmony reports, and a mod unpatching its own method.
        var byAttr = modAsm.GetType("AdaptMod.ByAttribute").GetMethod("Postfix");
        var manual = modAsm.GetType("AdaptMod.Manual").GetMethod("Prefix", BindingFlags.NonPublic | BindingFlags.Static);
        var reported = HarmonyLib.Harmony.GetPatchInfo(onLine);
        var procReported = HarmonyLib.PatchProcessor.GetPatchInfo(onLine);
        Ok(reported.Postfixes.Single().PatchMethod == byAttr && reported.Prefixes.Single().PatchMethod == manual && reported.Postfixes.Single().owner == "adaptmod"
            && procReported.Postfixes.Single().PatchMethod == byAttr && HarmonyLib.Harmony.GetAllPatchedMethods().Contains(onLine),
            "Harmony.GetPatchInfo reports the mod's own methods, with their owner: " + reported.Postfixes.Single().PatchMethod?.DeclaringType?.FullName);
        h.Unpatch(onLine, byAttr);
        seen.Clear();
        onLine.Invoke(handler, new[] { NewLine("Narrator", "unpatched") });
        var after = HarmonyLib.Harmony.GetPatchInfo(onLine);
        Ok(string.Join(" ", seen) == "manual:unpatched game:unpatched" && after.Postfixes.Count == 0 && after.Prefixes.Count == 1,
            "harmony.Unpatch(original, its own method) takes out the wrapper Harmony holds for it: " + string.Join(" ", seen));
        Ok(StoryKit.Foreign.ForeignAdapters.WrappersOf(byAttr).Count == 1, "the wrapper is still known by the mod's method");
        h.Patch(onLine, postfix: new HarmonyLib.HarmonyMethod(byAttr));
        seen.Clear();
        onLine.Invoke(handler, new[] { NewLine("Narrator", "again") });
        Ok(string.Join(" ", seen) == "manual:again game:again attr:Narrator:again:True", "patching it again works (the same wrapper): " + string.Join(" ", seen));

        // The player switches the mod off and on: its patches are taken off, and put back as they were.
        int taken = StoryKit.Foreign.PatchShelf.Take(modAsm);
        seen.Clear();
        onLine.Invoke(handler, new[] { NewLine("Narrator", "shelf") });
        Ok(taken == 2 && string.Join(" ", seen) == "game:shelf", $"switched off by the player: its patches are off ({taken}): " + string.Join(" ", seen));
        var shelfProblems = new List<string>();
        int put = StoryKit.Foreign.PatchShelf.PutBack(modAsm, shelfProblems);
        seen.Clear();
        onLine.Invoke(handler, new[] { NewLine("Narrator", "back") });
        Ok(put == 2 && shelfProblems.Count == 0 && string.Join(" ", seen) == "manual:back game:back attr:Narrator:back:True" && HarmonyLib.Harmony.GetPatchInfo(onLine).Postfixes.Single().owner == "adaptmod",
            $"switched on again: they are back, with their owner ({put}): " + string.Join(" ", seen) + " " + string.Join("; ", shelfProblems));

        int n = StoryKit.Foreign.ForeignHost.Unpatch(modAsm);
        seen.Clear();
        onLine.Invoke(handler, new[] { NewLine("Narrator", "again") });
        Ok(n == 2 && string.Join(" ", seen) == "game:again" && HarmonyLib.Harmony.GetPatchInfo(onLine).Prefixes.Count == 0,
            $"switching the mod off takes its wrapped patches back ({n}): " + string.Join(" ", seen));
        h.Patch(onLine, prefix: new HarmonyLib.HarmonyMethod(manual));
        h.Unpatch(onLine, HarmonyLib.HarmonyPatchType.All, "adaptmod");
        seen.Clear();
        onLine.Invoke(handler, new[] { NewLine("Narrator", "owner") });
        Ok(string.Join(" ", seen) == "game:owner", "unpatching by owner takes wrappers too: " + string.Join(" ", seen));

        // The retargeter: a mod built against the old type (in the old interop), as the player has it.
        var old = Build(Path.Combine(root, "old"), "OldFirstpass", "namespace Il2CppOld.Dialogue { public class Subtitle { public string text; } }");
        var oldMod = Build(Path.Combine(root, "oldmod"), "OldMod", """
            using HarmonyLib;
            namespace OldMod {
              [HarmonyPatch(typeof(Il2Cpp.Handler), "OnLine", new[] { typeof(Il2CppOld.Dialogue.Subtitle) })]
              internal static class P { public static void Postfix(Il2CppOld.Dialogue.Subtitle subtitle) { } }
              public static class Probe {
                public static object A() => typeof(Il2Cpp.Handler).GetMethod("OnLine", new[] { typeof(Il2CppOld.Dialogue.Subtitle) });
                public static object B() => AccessTools.Method(typeof(Il2Cpp.Handler), "OnLine", new[] { typeof(Il2CppOld.Dialogue.Subtitle) });
                public static object C() => typeof(Il2Cpp.Handler).GetMethod("OnLine", System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance, null, new[] { typeof(Il2CppOld.Dialogue.Subtitle) }, null);
              }
            }
            """, harmony, old, game);
        var world = new ForeignWorld();
        world.AddDir(Path.Combine(root, "Interop"), ForeignWorld.Kinds.Interop);
        world.AddDir(Path.Combine(root, "compat"), ForeignWorld.Kinds.Compat);
        world.AddFile(harmony, ForeignWorld.Kinds.Core);
        foreach (var p in ((AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") as string) ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
            world.AddFile(p, ForeignWorld.Kinds.Framework);
        Ok(world.AdapterGameType("TestLegacy.Subtitle") == "Il2Cpp.Line", "a stand-in's ForeignAdapter is read from its file");
        var outFile = Path.Combine(root, "cache", "OldMod.x.dll");
        RetargetResult r;
        using (var rt = new ForeignRetarget(world)) r = rt.Run(oldMod, outFile);
        Ok(r.UsesStandInTypes && r.Changed, "the mod names a stand-in type: " + string.Join("; ", r.Notes));
        using (var md = ModuleDefinition.ReadModule(outFile))
        {
            var p = md.GetType("OldMod.P");
            var hp = p.CustomAttributes.Single(a => a.AttributeType.Name == "HarmonyPatch");
            var types = ((CustomAttributeArgument[])hp.ConstructorArguments[2].Value).Select(a => ((TypeReference)a.Value).FullName).ToList();
            Ok(types.SequenceEqual(new[] { "Il2Cpp.Line" }), "[HarmonyPatch] argument types name the game type: " + string.Join(",", types));
            Ok(p.Methods.Single(m => m.Name == "Postfix").Parameters[0].ParameterType.FullName == "TestLegacy.Subtitle", "the patch method's parameter is the stand-in type");
            var calls = md.GetType("OldMod.Probe").Methods.Where(m => m.HasBody).SelectMany(m => m.Body.Instructions).Where(i => i.Operand is MethodReference)
                .Select(i => ((MethodReference)i.Operand).DeclaringType.FullName + "::" + ((MethodReference)i.Operand).Name).Where(c => c.Contains("Method")).ToList();
            Ok(calls.Count == 3 && calls.All(c => c.StartsWith("StoryKit.Foreign.ForeignReflection::")), "lookups by parameter types go through ForeignReflection: " + string.Join(", ", calls));
        }
    }

    static System.Collections.IEnumerator Inner(List<string> log) { yield return null; yield return null; log.Add("inner done"); }
    static System.Collections.IEnumerator Outer(List<string> log, object other) { yield return other; log.Add("outer goes on"); }
    static object _self;
    static System.Collections.IEnumerator Self(List<string> log) { yield return null; yield return _self; log.Add("self goes on"); }

    /// <summary><c>yield return MelonCoroutines.Start(Other())</c> waits until the other coroutine has ended.</summary>
    static void Coroutines()
    {
        var log = new List<string>();
        void Ticks(int n) { for (int i = 0; i < n; i++) StoryKit.Foreign.ForeignCoroutines.Tick(StoryKit.Foreign.ForeignCoroutines.Phase.Update); }
        StoryKit.Foreign.ForeignCoroutines.Start(Outer(log, StoryKit.Foreign.ForeignCoroutines.Start(Inner(log))));
        Ticks(1);
        Ok(log.Count == 0, "the outer coroutine waits: " + string.Join(", ", log));
        Ticks(5);
        Ok(log.SequenceEqual(new[] { "inner done", "outer goes on" }), "a coroutine that yields another one goes on after it: " + string.Join(", ", log));
        log.Clear();
        var stopped = StoryKit.Foreign.ForeignCoroutines.Start(Inner(log));
        StoryKit.Foreign.ForeignCoroutines.Start(Outer(log, stopped));
        StoryKit.Foreign.ForeignCoroutines.Stop(stopped);
        Ticks(3);
        Ok(log.SequenceEqual(new[] { "outer goes on" }), "it goes on when the other one is stopped");
        log.Clear();
        _self = StoryKit.Foreign.ForeignCoroutines.Start(Self(log));
        Ticks(4);
        Ok(log.Count == 1, "a coroutine that yields itself doesn't wait forever");
    }

    /// <summary>As the runtime wires it (CodeMods.WireApi): a foreign mod's awaits come back to the main thread, behind
    /// its fence, and blocking on a task doesn't hang.</summary>
    static void Async()
    {
        var log = new LogBook();
        var fence = new StoryKit.Foreign.Fence("Async Mod", log, typeof(Program).Assembly);
        var seen = new List<string>();
        string result = null;
        var t = new Thread(() =>
        {
            int me = Environment.CurrentManagedThreadId;
            StoryKit.MainThread.Attach(null);
            StoryKit.Foreign.ForeignHost.EnterAsync = f => StoryKit.MainThread.Enter((StoryKit.ModContext)(f.Async ??= new StoryKit.ModContext(run => f.Run("async", run), () => f.Off)));
            StoryKit.Foreign.ForeignHost.LeaveAsync = StoryKit.MainThread.Leave;
            async void Boom() { await Task.Delay(5); seen.Add((Environment.CurrentManagedThreadId == me) + " " + StoryKit.Foreign.ForeignHost.Current?.Where); throw new InvalidOperationException("async boom"); }
            async Task<int> Load() { await Task.Delay(5); return 42; }
            fence.Run("OnUpdate", Boom);
            var clock = System.Diagnostics.Stopwatch.StartNew();
            while (fence.Errors == 0 && clock.ElapsedMilliseconds < 5000) { StoryKit.MainThread.Pump(); Thread.Yield(); }
            bool clean = SynchronizationContext.Current == null;
            fence.Run("OnUpdate", () => seen.Add("got " + Load().Result));
            // A coroutine's step too.
            System.Collections.IEnumerator Step() { seen.Add("step " + (SynchronizationContext.Current is StoryKit.ModContext)); yield break; }
            StoryKit.Foreign.ForeignCoroutines.Start(Step(), fence);
            result = $"{clean} " + string.Join(", ", seen);
            StoryKit.MainThread.Detach();
        }) { IsBackground = true };
        t.Start();
        bool ended = t.Join(20000);
        StoryKit.Foreign.ForeignHost.EnterAsync = null;
        StoryKit.Foreign.ForeignHost.LeaveAsync = null;
        Ok(ended, "a mod that blocks on .Result doesn't hang the game");
        Ok(result == "True True async, got 42, step True", "after an await the mod is on the main thread and current; the context is put back: " + result);
        Ok(fence.Errors == 1 && log.Errors.Any(e => e.Contains("async boom")), "an async void method's exception counts against its mod: " + string.Join(" | ", log.Errors));
    }

    /// <summary>Preparing MyMod must not delete the retargeted copy of its own library MyMod.Core, prepared just before.</summary>
    static void CacheCleanup()
    {
        var dir = Path.Combine(_dir, "drop-others");
        Directory.CreateDirectory(dir);
        const string Old = "0123456789abcdef", New = "fedcba9876543210";
        foreach (var f in new[] { $"MyMod.{Old}.dll", $"MyMod.{Old}.info", $"MyMod.{New}.dll", $"MyMod.Core.{Old}.dll", $"MyMod.Core.{Old}.info", $"MyMod.{Old}.dll.info", "MyMod.notes.info", "MyMod2.dll" })
            File.WriteAllText(Path.Combine(dir, f), "");
        CodeCache.DropOthers(dir, "MyMod", "MyMod." + New);
        var left = Directory.GetFiles(dir).Select(Path.GetFileName).OrderBy(x => x, StringComparer.Ordinal).ToList();
        Ok(left.SequenceEqual(new[] { $"MyMod.Core.{Old}.dll", $"MyMod.Core.{Old}.info", $"MyMod.{New}.dll", "MyMod.notes.info", "MyMod2.dll" }), "only the mod's own old builds go: " + string.Join(", ", left));
    }

    static void BepInExConfig()
    {
        var path = Path.Combine(_dir, "test.cfg");
        File.WriteAllText(path, """
            [A]
            Path = C:\Users\me\new\table
            Quoted = "D:\temp\x"
            Escaped = C:\\new\\table
            Regex = \d+\s
            Text = "hello"
            Lines = one\ntwo
            """);
        var c = new BepInEx.Configuration.ConfigFile(path, false);
        string Get(string key) => c.Bind("A", key, "", "").Value;
        Ok(Get("Path") == @"C:\Users\me\new\table", "a Windows path with single backslashes is read as it is: " + Get("Path"));
        Ok(Get("Quoted") == @"""D:\temp\x""", "a quoted one too, with its quotes: " + Get("Quoted"));
        Ok(Get("Escaped") == @"C:\new\table", "an escaped path is unescaped: " + Get("Escaped"));
        Ok(Get("Regex") == @"\d+\s", "a backslash that starts no escape stays: " + Get("Regex"));
        Ok(Get("Text") == "\"hello\"" && Get("Lines") == "one\ntwo", "quotes are part of a text; an escaped line break is one");
        c.Save();
        var again = new BepInEx.Configuration.ConfigFile(path, false);
        Ok(new[] { "Path", "Quoted", "Escaped", "Regex", "Text", "Lines" }.All(k => again.Bind("A", k, "", "").Value == Get(k)), "every value reads back the same after the file is written");
    }

    static void BepInExDependencies()
    {
        string Plugin(string name, string deps, string load) => $$"""
              [BepInEx.BepInPlugin("t.{{name}}", "{{name}}", "1.0.0")] {{deps}}
              public class {{name}} : BepInEx.Unity.IL2CPP.BasePlugin { public override void Load() { {{load}} Ran.List.Add("{{name}}"); } }
            """;
        string Needs(string id, bool soft = false) => $"[BepInEx.BepInDependency(\"t.{id}\", BepInEx.BepInDependency.DependencyFlags.{(soft ? "SoftDependency" : "HardDependency")})]";
        var dir = Path.Combine(_dir, "bepinex", "StoryMods");
        StoryKit.Foreign.ForeignHost.StoryMods = dir;
        var ran = Build(dir, "Ran", "public static class Ran { public static System.Collections.Generic.List<string> List = new System.Collections.Generic.List<string>(); }");
        var modules = new List<StoryKit.Foreign.ForeignModule>();
        void Add(string name, string deps, string load = "")
        {
            var path = Build(dir, "Dep" + name, Plugin(name, deps, load), ran, typeof(Program).Assembly.Location);
            var m = new StoryKit.Foreign.ForeignModule { Original = path, Loaded = path, Root = dir, Kind = "bepinex", Assembly = AssemblyLoadContext.Default.LoadFromAssemblyPath(path) };
            StoryKit.Foreign.ForeignHost.Register(m);
            modules.Add(m);
        }
        var list = (List<string>)AssemblyLoadContext.Default.LoadFromAssemblyPath(ran).GetType("Ran").GetField("List").GetValue(null);
        Add("OnMissing", Needs("Missing"));
        Add("OnOnMissing", Needs("OnMissing"));
        Add("Broken", "", "if (Ran.List != null) throw new System.InvalidOperationException(\"load boom\");");
        Add("OnBroken", Needs("Broken"));
        Add("OnOnBroken", Needs("OnBroken"));
        Add("SoftOnBroken", Needs("Broken", soft: true));
        Add("OnFine", Needs("Fine"));
        Add("Fine", "");
        var loader = new BepInEx.Unity.IL2CPP.ChainloaderStandIn();
        var logs = StoryKit.Foreign.ForeignHost.LogFactory;
        StoryKit.Foreign.ForeignHost.LogFactory = _ => new NullLog();
        try { loader.Start(modules); }
        finally { StoryKit.Foreign.ForeignHost.LogFactory = logs; }
        Ok(list.OrderBy(x => x, StringComparer.Ordinal).SequenceEqual(new[] { "Fine", "OnFine", "SoftOnBroken" }) && list.IndexOf("Fine") < list.IndexOf("OnFine"),
            "a plugin whose required dependency doesn't run isn't loaded, however far down; a soft one is no reason: " + string.Join(", ", list));
        string Why(string n) => loader.Status.First(s => s.Name == n).Problem ?? "";
        Ok(Why("OnMissing").Contains("isn't installed") && Why("OnOnMissing").Contains("t.OnMissing") && Why("OnBroken").Contains("t.Broken") && Why("OnOnBroken").Contains("t.OnBroken"), "each says which: " + Why("OnOnBroken"));
        var plugins = BepInEx.Unity.IL2CPP.IL2CPPChainloader.Instance.Plugins;
        Ok(!plugins.ContainsKey("t.Broken") && !plugins.ContainsKey("t.OnBroken") && plugins.ContainsKey("t.Fine"), "only the plugins that run are in the chainloader's list");
    }

    sealed class LogBook : StoryKit.Foreign.IForeignLog
    {
        public readonly List<string> Warnings = new(), Errors = new(), Messages = new();
        public void Msg(string m) => Messages.Add(m);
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
