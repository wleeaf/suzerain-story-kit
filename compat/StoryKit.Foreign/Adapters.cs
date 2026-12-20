using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using HarmonyLib;
using Mono.Cecil;
using Mono.Cecil.Cil;
using MethodAttributes = Mono.Cecil.MethodAttributes;
using TypeAttributes = Mono.Cecil.TypeAttributes;

namespace StoryKit.Foreign;

/// <summary>
/// Harmony patches written against a type the game no longer has. A stand-in assembly declares how to make its
/// stand-in type from the game type that took its place (<see cref="ForeignAdapterAttribute"/>); when a patch method
/// has a parameter of a stand-in type where the patched method has that game type (by name, or the only parameter of
/// that type), Harmony is given a wrapper instead: the game's parameter, converted, then the mod's method. The rest of
/// the patch (its other parameters, __instance, __result, its priority) is as the mod wrote it.
/// Applied by <see cref="PatchGuard"/> just before HarmonyX builds a patched method, so every way of patching (an
/// attribute class, Harmony.Patch, a stand-in loader's PatchAll) goes through it.
/// </summary>
public static class ForeignAdapters
{
    public sealed class Adapter
    {
        public Type Legacy { get; internal set; }
        public Type Game { get; internal set; }
        public MethodInfo Convert { get; internal set; }
    }

    static readonly object Lock = new();
    static readonly Dictionary<Assembly, List<Adapter>> ByAssembly = new();
    static readonly Dictionary<(MethodBase, MethodInfo), MethodInfo> Wrappers = new();
    static readonly Dictionary<MethodInfo, MethodInfo> WrapperOf = new();
    static readonly Dictionary<MethodInfo, List<MethodInfo>> WrappersOfPatch = new();
    static int _count;

    /// <summary>Called after a patch was adapted: the patched method, the mod's patch method, the wrapper.</summary>
    public static event Action<MethodBase, MethodInfo, MethodInfo> Adapted;

    /// <summary>The adapters its own assembly declares for <paramref name="legacy"/>.</summary>
    public static IReadOnlyList<Adapter> For(Type legacy)
    {
        if (legacy == null) return Array.Empty<Adapter>();
        if (legacy.IsByRef) legacy = legacy.GetElementType();
        var all = Of(legacy.Assembly);
        return all.Count == 0 ? all : all.Where(a => a.Legacy == legacy).ToList();
    }

    /// <summary>The game type <paramref name="legacy"/> is made from, or null.</summary>
    public static Type GameTypeOf(Type legacy) => legacy == null ? null : For(legacy).FirstOrDefault()?.Game;

    static List<Adapter> Of(Assembly a)
    {
        lock (Lock)
        {
            if (ByAssembly.TryGetValue(a, out var have)) return have;
            var list = new List<Adapter>();
            IEnumerable<ForeignAdapterAttribute> attrs;
            try { attrs = a.GetCustomAttributes<ForeignAdapterAttribute>().ToList(); } catch { attrs = Array.Empty<ForeignAdapterAttribute>(); }
            foreach (var at in attrs)
            {
                if (at.Legacy == null || string.IsNullOrEmpty(at.Converter)) continue;
                var convert = at.Legacy.GetMethods(BindingFlags.Public | BindingFlags.Static)
                    .FirstOrDefault(m => m.Name == at.Converter && m.GetParameters().Length == 1 && at.Legacy.IsAssignableFrom(m.ReturnType)
                                         && (at.GameType == null || m.GetParameters()[0].ParameterType.FullName == at.GameType));
                if (convert == null)
                {
                    ForeignHost.Log("Story Kit").Warning($"{a.GetName().Name}: ForeignAdapter for {at.Legacy.FullName} names {at.Converter}({at.GameType}), which it doesn't have.");
                    continue;
                }
                list.Add(new Adapter { Legacy = at.Legacy, Game = convert.GetParameters()[0].ParameterType, Convert = convert });
            }
            ByAssembly[a] = list;
            return list;
        }
    }

    /// <summary>The mod's own patch method behind a wrapper (or the method itself).</summary>
    public static MethodInfo OriginalOf(MethodInfo m)
    {
        if (m == null) return null;
        lock (Lock) return WrapperOf.TryGetValue(m, out var o) ? o : m;
    }

    /// <summary>The wrappers made for a mod's patch method (one per patched method it was adapted to).</summary>
    public static IReadOnlyList<MethodInfo> WrappersOf(MethodInfo patch)
    {
        if (patch == null) return Array.Empty<MethodInfo>();
        lock (Lock) return WrappersOfPatch.TryGetValue(patch, out var l) ? l.ToArray() : Array.Empty<MethodInfo>();
    }

    static bool AnyWrappers { get { lock (Lock) return WrapperOf.Count > 0; } }

    /// <summary>After HarmonyX's PatchInfo.RemovePatch(patch): a mod that unpatches its own method
    /// (harmony.Unpatch(original, itsMethod)) takes out the wrapper Harmony holds for it too.</summary>
    internal static void RemovedPatch(PatchInfo info, MethodInfo patch)
    {
        if (info == null || patch == null || WrappersOf(patch).Count == 0) return;
        bool Keep(Patch p) => OriginalOf(p?.PatchMethod) != patch;
        info.prefixes = info.prefixes.Where(Keep).ToArray();
        info.postfixes = info.postfixes.Where(Keep).ToArray();
        info.finalizers = info.finalizers.Where(Keep).ToArray();
    }

    /// <summary>What Harmony.GetPatchInfo reports: each wrapper as the mod's own method (owner, priority and order as
    /// they are), so a mod looking for its patch finds it, and Unpatch with what it reports works.</summary>
    internal static Patches Reported(Patches patches)
    {
        if (patches == null || !AnyWrappers) return patches;
        bool any = false;
        Patch[] Map(IEnumerable<Patch> list) => list.Select(p =>
        {
            var o = OriginalOf(p.PatchMethod);
            if (o == p.PatchMethod) return p;
            any = true;
            return new Patch(o, p.index, p.owner, p.priority, p.before, p.after, p.debug, p.wrapTryCatch, p.debugEmitPath);
        }).ToArray();
        var r = new Patches(Map(patches.Prefixes), Map(patches.Postfixes), Map(patches.Transpilers), Map(patches.Finalizers), Map(patches.ILManipulators));
        return any ? r : patches;
    }

    /// <summary>Puts wrappers in place of the patches of <paramref name="info"/> that need one.</summary>
    public static void Adapt(MethodBase original, PatchInfo info)
    {
        if (original == null || info == null) return;
        info.prefixes = AdaptAll(original, info.prefixes);
        info.postfixes = AdaptAll(original, info.postfixes);
        info.finalizers = AdaptAll(original, info.finalizers);
    }

    static Patch[] AdaptAll(MethodBase original, Patch[] patches)
    {
        if (patches == null) return patches;
        Patch[] r = null;
        for (int i = 0; i < patches.Length; i++)
        {
            var p = patches[i];
            var w = p?.PatchMethod == null ? null : WrapperFor(original, p.PatchMethod);
            if (w == null) continue;
            r ??= (Patch[])patches.Clone();
            r[i] = new Patch(w, p.index, p.owner, p.priority, p.before, p.after, p.debug, p.wrapTryCatch, p.debugEmitPath);
        }
        return r ?? patches;
    }

    sealed class Plan
    {
        public string Name;
        public Type Type;
        public MethodInfo Convert;
    }

    /// <summary>The wrapper for a patch method on a method, or null when it needs none (or can't have one).</summary>
    public static MethodInfo WrapperFor(MethodBase original, MethodInfo patch)
    {
        lock (Lock)
        {
            if (WrapperOf.ContainsKey(patch)) return null; // already a wrapper
            if (Wrappers.TryGetValue((original, patch), out var have)) return have;
        }
        MethodInfo w = null;
        try
        {
            var plan = PlanFor(original, patch);
            if (plan != null)
            {
                w = Build(patch, plan);
                try { Adapted?.Invoke(original, patch, w); } catch { }
                var ctx = ForeignHost.ContextOf(patch.DeclaringType?.Assembly);
                var log = ctx?.Fence?.Log ?? ForeignHost.Log(ctx?.Name ?? patch.DeclaringType?.Assembly.GetName().Name ?? "Harmony");
                var changed = plan.Select((p, i) => (p, i)).Where(x => x.p.Convert != null)
                    .Select(x => $"{patch.GetParameters()[x.i].ParameterType.Name} {patch.GetParameters()[x.i].Name} from {x.p.Type.Name} {x.p.Name}");
                log.Msg($"Its Harmony patch {patch.DeclaringType?.Name}.{patch.Name} of {original.DeclaringType?.FullName}.{original.Name} takes {string.Join(", ", changed)} (made by {string.Join(", ", plan.Where(p => p.Convert != null).Select(p => p.Convert.DeclaringType.Name + "." + p.Convert.Name).Distinct())}).");
            }
        }
        catch (Exception e)
        {
            ForeignHost.Log("Story Kit").Warning($"Couldn't adapt the Harmony patch {patch.DeclaringType?.FullName}.{patch.Name} to {original.DeclaringType?.FullName}.{original.Name}: {e.GetType().Name}: {e.Message}");
            w = null;
        }
        lock (Lock)
        {
            Wrappers[(original, patch)] = w;
            if (w != null)
            {
                WrapperOf[w] = patch;
                if (!WrappersOfPatch.TryGetValue(patch, out var list)) WrappersOfPatch[patch] = list = new List<MethodInfo>();
                list.Add(w);
            }
        }
        return w;
    }

    static List<Plan> PlanFor(MethodBase original, MethodInfo patch)
    {
        if (!patch.IsStatic || patch.ContainsGenericParameters) return null;
        var ps = patch.GetParameters();
        if (!ps.Any(p => !p.ParameterType.IsByRef && For(p.ParameterType).Count > 0)) return null;
        var os = original.GetParameters();
        var plan = new List<Plan>();
        bool any = false;
        foreach (var p in ps)
        {
            var name = NameOf(p);
            var step = new Plan { Name = name, Type = p.ParameterType };
            plan.Add(step);
            if (name.StartsWith("__", StringComparison.Ordinal) || p.ParameterType.IsByRef) continue;
            var adapters = For(p.ParameterType);
            if (adapters.Count == 0) continue;
            var byName = os.FirstOrDefault(o => o.Name == name);
            if (byName != null && Fits(p.ParameterType, byName.ParameterType)) continue; // takes it as it is
            ParameterInfo target = null;
            Adapter via = null;
            if (byName != null) { via = adapters.FirstOrDefault(a => Fits(a.Game, byName.ParameterType)); if (via != null) target = byName; }
            if (target == null)
            {
                var candidates = os.Where(o => adapters.Any(a => Fits(a.Game, o.ParameterType))).ToList();
                if (candidates.Count != 1) continue; // none, or not sure which: left to Harmony
                target = candidates[0];
                via = adapters.First(a => Fits(a.Game, target.ParameterType));
            }
            step.Name = target.Name;
            step.Type = target.ParameterType;
            step.Convert = via.Convert;
            any = true;
        }
        if (!any) return null;
        // A wrapper's parameter names must stay distinct (two legacy parameters can't both be the same game one).
        if (plan.Select(p => p.Name).Distinct(StringComparer.Ordinal).Count() != plan.Count) return null;
        return plan;
    }

    /// <summary>The name Harmony matches a patch parameter by ([HarmonyArgument] counts).</summary>
    static string NameOf(ParameterInfo p)
    {
        var a = p.GetCustomAttribute<HarmonyArgument>();
        if (a == null) return p.Name;
        if (!string.IsNullOrEmpty(a.OriginalName)) return a.OriginalName;
        return a.Index >= 0 ? "__" + a.Index : p.Name;
    }

    /// <summary>A value of the game's parameter type can be passed as <paramref name="game"/> as it is.</summary>
    static bool Fits(Type game, Type originalParameter)
    {
        if (originalParameter.IsByRef) return false;
        return game == originalParameter || game.IsAssignableFrom(originalParameter);
    }

    /// <summary>A small assembly with one public static method: the patch's signature with the adapted parameters as the
    /// game has them, converting those and calling the patch. [IgnoresAccessChecksTo] lets it call a mod's internal
    /// patch class.</summary>
    static MethodInfo Build(MethodInfo patch, List<Plan> plan)
    {
        int n = Interlocked.Increment(ref _count);
        var asmName = "StoryKit.Adapters." + n;
        var asm = AssemblyDefinition.CreateAssembly(new AssemblyNameDefinition(asmName, new Version(1, 0, 0, 0)), asmName, ModuleKind.Dll);
        var module = asm.MainModule;

        var ignore = new TypeDefinition("System.Runtime.CompilerServices", "IgnoresAccessChecksToAttribute",
            TypeAttributes.Public | TypeAttributes.Sealed | TypeAttributes.Class | TypeAttributes.BeforeFieldInit, module.ImportReference(typeof(Attribute)));
        var ctor = new MethodDefinition(".ctor", MethodAttributes.Public | MethodAttributes.HideBySig | MethodAttributes.SpecialName | MethodAttributes.RTSpecialName, module.TypeSystem.Void);
        ctor.Parameters.Add(new ParameterDefinition("assemblyName", Mono.Cecil.ParameterAttributes.None, module.TypeSystem.String));
        var il0 = ctor.Body.GetILProcessor();
        il0.Emit(OpCodes.Ldarg_0);
        il0.Emit(OpCodes.Call, module.ImportReference(typeof(Attribute).GetConstructor(BindingFlags.NonPublic | BindingFlags.Instance, null, Type.EmptyTypes, null)));
        il0.Emit(OpCodes.Ret);
        ignore.Methods.Add(ctor);
        module.Types.Add(ignore);
        var reach = new HashSet<string>(StringComparer.Ordinal) { patch.Module.Assembly.GetName().Name };
        foreach (var p in plan)
        {
            reach.Add((p.Type.IsByRef ? p.Type.GetElementType() : p.Type).Assembly.GetName().Name);
            if (p.Convert != null) reach.Add(p.Convert.Module.Assembly.GetName().Name);
        }
        foreach (var name in reach)
            asm.CustomAttributes.Add(new CustomAttribute(ctor) { ConstructorArguments = { new CustomAttributeArgument(module.TypeSystem.String, name) } });

        var type = new TypeDefinition("StoryKit.Adapters", "Adapter" + n, TypeAttributes.Public | TypeAttributes.Abstract | TypeAttributes.Sealed | TypeAttributes.Class, module.TypeSystem.Object);
        module.Types.Add(type);
        var m = new MethodDefinition(patch.Name, MethodAttributes.Public | MethodAttributes.Static | MethodAttributes.HideBySig, module.ImportReference(patch.ReturnType));
        var ps = patch.GetParameters();
        for (int i = 0; i < plan.Count; i++)
        {
            var attrs = ps[i].IsOut ? Mono.Cecil.ParameterAttributes.Out : Mono.Cecil.ParameterAttributes.None;
            m.Parameters.Add(new ParameterDefinition(plan[i].Name, attrs, module.ImportReference(plan[i].Type)));
        }
        type.Methods.Add(m);
        var il = m.Body.GetILProcessor();
        for (int i = 0; i < plan.Count; i++)
        {
            il.Emit(OpCodes.Ldarg, m.Parameters[i]);
            if (plan[i].Convert != null) il.Emit(OpCodes.Call, module.ImportReference(plan[i].Convert));
        }
        il.Emit(OpCodes.Call, module.ImportReference(patch));
        il.Emit(OpCodes.Ret);

        using var ms = new MemoryStream();
        asm.Write(ms);
        var loaded = Assembly.Load(ms.ToArray());
        return loaded.GetType("StoryKit.Adapters.Adapter" + n).GetMethod(patch.Name, BindingFlags.Public | BindingFlags.Static);
    }
}

/// <summary>
/// Method lookups by parameter types, for mods that name a stand-in type: the retargeter points a mod's calls of
/// Type.GetMethod(..., Type[] ...) and AccessTools.Method/DeclaredMethod(..., Type[] ...) here. Each asks as the mod
/// did first; when that finds nothing, it asks again with each stand-in type replaced by the game type it is made from,
/// so a mod checking that the game still has OnConversationLine(Subtitle) finds OnConversationLine(DialogueLine).
/// </summary>
public static class ForeignReflection
{
    static Type[] Game(Type[] types)
    {
        if (types == null) return null;
        Type[] r = null;
        for (int i = 0; i < types.Length; i++)
        {
            var g = types[i] == null ? null : ForeignAdapters.GameTypeOf(types[i]);
            if (g == null) continue;
            r ??= (Type[])types.Clone();
            r[i] = g;
        }
        return r;
    }

    public static MethodInfo GetMethod(Type type, string name, Type[] types)
        => type.GetMethod(name, types) ?? (Game(types) is { } g ? type.GetMethod(name, g) : null);

    public static MethodInfo GetMethod(Type type, string name, Type[] types, ParameterModifier[] modifiers)
        => type.GetMethod(name, types, modifiers) ?? (Game(types) is { } g ? type.GetMethod(name, g, modifiers) : null);

    public static MethodInfo GetMethod(Type type, string name, BindingFlags bindingAttr, Type[] types)
        => type.GetMethod(name, bindingAttr, types) ?? (Game(types) is { } g ? type.GetMethod(name, bindingAttr, g) : null);

    public static MethodInfo GetMethod(Type type, string name, BindingFlags bindingAttr, Binder binder, Type[] types, ParameterModifier[] modifiers)
        => type.GetMethod(name, bindingAttr, binder, types, modifiers) ?? (Game(types) is { } g ? type.GetMethod(name, bindingAttr, binder, g, modifiers) : null);

    public static MethodInfo GetMethod(Type type, string name, BindingFlags bindingAttr, Binder binder, CallingConventions callConvention, Type[] types, ParameterModifier[] modifiers)
        => type.GetMethod(name, bindingAttr, binder, callConvention, types, modifiers) ?? (Game(types) is { } g ? type.GetMethod(name, bindingAttr, binder, callConvention, g, modifiers) : null);

    public static MethodInfo Method(Type type, string name, Type[] parameters, Type[] generics)
        => AccessTools.Method(type, name, parameters, generics) ?? (Game(parameters) is { } g ? AccessTools.Method(type, name, g, generics) : null);

    public static MethodInfo Method(string typeColonName, Type[] parameters, Type[] generics)
        => AccessTools.Method(typeColonName, parameters, generics) ?? (Game(parameters) is { } g ? AccessTools.Method(typeColonName, g, generics) : null);

    public static MethodInfo DeclaredMethod(Type type, string name, Type[] parameters, Type[] generics)
        => AccessTools.DeclaredMethod(type, name, parameters, generics) ?? (Game(parameters) is { } g ? AccessTools.DeclaredMethod(type, name, g, generics) : null);

    public static MethodInfo DeclaredMethod(string typeColonName, Type[] parameters, Type[] generics)
        => AccessTools.DeclaredMethod(typeColonName, parameters, generics) ?? (Game(parameters) is { } g ? AccessTools.DeclaredMethod(typeColonName, g, generics) : null);
}
