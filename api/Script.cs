using System;
using System.Globalization;
using System.Reflection;
using System.Text.RegularExpressions;

namespace StoryKit;

/// <summary>
/// The game's own script language (Lua): the conditions and instructions the editor writes. Use it from C#, and give
/// the editor's conditions and instructions functions written in C#.
/// <code>
/// Script.Run("Set.BaseGame.Budget(5)");                 // an instruction, as in the editor
/// if (Script.Check("BaseGame.Budget &lt; 0")) ...          // a condition
/// Script.Function("MyMod.Interest", (double turns) => turns * 2);   // then, in an editor rule: MyMod.Interest(3) > 4
/// </code>
/// </summary>
public static class Script
{
    /// <summary>Runs an instruction (or several) in the game's script, as the editor's instructions run.</summary>
    public static void Run(string instruction)
    {
        Need("Script.Run");
        if (!string.IsNullOrWhiteSpace(instruction)) KitCore.G.Run(instruction);
    }

    /// <summary>Whether a condition in the game's script holds now (<c>"BaseGame.Budget &gt; 10 and RiziaDLC.War"</c>).</summary>
    public static bool Check(string condition)
    {
        Need("Script.Check");
        return string.IsNullOrWhiteSpace(condition) || KitCore.G.Check(condition);
    }

    /// <summary>The value of an expression in the game's script: a bool, a double, a string or null.</summary>
    public static object Eval(string expression)
    {
        Need("Script.Eval");
        return KitCore.G.Eval(expression);
    }

    static readonly Regex FunctionName = new(@"^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$");

    /// <summary>A function the game's script can call: in an editor condition or instruction write
    /// <c>Name(arguments)</c>. A name is one word or <c>Mod.Word</c>; use your mod's name as the first part so two mods
    /// never clash. The arguments come as bools, doubles and strings; the result may be a bool, a number, a string or
    /// nothing. The function is fenced like everything else: if it throws, the script sees <c>nil</c>.</summary>
    public static void Function(string name, Func<object[], object> function) => Add(name, function, Assembly.GetCallingAssembly(), function);

    /// <summary>A function with no arguments (see <see cref="Function(string, Func{object[], object})"/>).</summary>
    public static void Function<TResult>(string name, Func<TResult> function)
        => Add(name, _ => function(), Assembly.GetCallingAssembly(), function);

    /// <summary>A function with one argument (see <see cref="Function(string, Func{object[], object})"/>).</summary>
    public static void Function<T1, TResult>(string name, Func<T1, TResult> function)
        => Add(name, a => function(Arg<T1>(a, 0, name)), Assembly.GetCallingAssembly(), function);

    /// <summary>A function with two arguments (see <see cref="Function(string, Func{object[], object})"/>).</summary>
    public static void Function<T1, T2, TResult>(string name, Func<T1, T2, TResult> function)
        => Add(name, a => function(Arg<T1>(a, 0, name), Arg<T2>(a, 1, name)), Assembly.GetCallingAssembly(), function);

    /// <summary>A function with three arguments (see <see cref="Function(string, Func{object[], object})"/>).</summary>
    public static void Function<T1, T2, T3, TResult>(string name, Func<T1, T2, T3, TResult> function)
        => Add(name, a => function(Arg<T1>(a, 0, name), Arg<T2>(a, 1, name), Arg<T3>(a, 2, name)), Assembly.GetCallingAssembly(), function);

    /// <summary>An action the game's script can call, with no result (in an instruction: <c>MyMod.Reset()</c>).</summary>
    public static void Action(string name, Action action)
        => Add(name, _ => { action(); return null; }, Assembly.GetCallingAssembly(), action);

    /// <summary>An action with one argument.</summary>
    public static void Action<T1>(string name, Action<T1> action)
        => Add(name, a => { action(Arg<T1>(a, 0, name)); return null; }, Assembly.GetCallingAssembly(), action);

    /// <summary>An action with two arguments.</summary>
    public static void Action<T1, T2>(string name, Action<T1, T2> action)
        => Add(name, a => { action(Arg<T1>(a, 0, name), Arg<T2>(a, 1, name)); return null; }, Assembly.GetCallingAssembly(), action);

    static void Add(string name, Func<object[], object> fn, Assembly caller, Delegate original)
    {
        if (name == null || !FunctionName.IsMatch(name)) throw new ArgumentException($"Script.Function: \"{name}\" is not a function name (a word, or Mod.Word: letters, digits and _).", nameof(name));
        if (fn == null) throw new ArgumentNullException(nameof(fn));
        if (KitCore.Game == null) throw new InvalidOperationException("The Story Kit runtime is not running.");
        KitCore.G.AddFunction(name, fn, KitCore.OwnerOf(original, caller));
    }

    static T Arg<T>(object[] args, int i, string fn)
    {
        object v = args != null && i < args.Length ? args[i] : null;
        var t = typeof(T);
        try
        {
            if (v == null) return default;
            if (t.IsInstanceOfType(v)) return (T)v;
            if (t == typeof(string)) return (T)(object)Convert.ToString(v, CultureInfo.InvariantCulture);
            if (t == typeof(bool)) return (T)(object)(v is double d ? d != 0 : Convert.ToBoolean(v, CultureInfo.InvariantCulture));
            if (t.IsEnum) return (T)Enum.Parse(t, Convert.ToString(v, CultureInfo.InvariantCulture), true);
            return (T)Convert.ChangeType(v, Nullable.GetUnderlyingType(t) ?? t, CultureInfo.InvariantCulture);
        }
        catch (Exception e) when (e is FormatException or InvalidCastException or OverflowException or ArgumentException)
        {
            throw new ArgumentException($"{fn}: argument {i + 1} is {Describe(v)}, not a {t.Name}.");
        }
    }

    static string Describe(object v) => v switch { null => "nil", string s => $"the text \"{s}\"", bool b => b ? "true" : "false", _ => v.ToString() };

    static void Need(string what)
    {
        if (!(KitCore.Game?.InGame ?? false)) throw new InvalidOperationException($"{what}: there is no game running (the game's script runs only in a game).");
    }
}
