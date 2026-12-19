using System;
using System.Globalization;

namespace StoryKit;

/// <summary>
/// The story's variables: the game's own (<c>BaseGame.Budget</c>, <c>RiziaDLC.Treasury</c>, ...) and the ones mods
/// declare in the editor. They are saved with the game. Names are the ones the editor and the game's scripts use.
/// <code>
/// int budget = Vars.Int("BaseGame.Budget");
/// Vars.Set("MyMod.LoanTaken", true);
/// </code>
/// Variables only exist in a game: in the main menu <see cref="Has"/> is false and the getters give their fallback.
/// </summary>
public static class Vars
{
    /// <summary>Whether the story has a variable of that name now.</summary>
    public static bool Has(string name) => KitCore.Game != null && KitCore.Game.InGame && KitCore.G.HasVar(name);

    /// <summary>The names of the game's declared variables that start with <paramref name="prefix"/> (all of them when it
    /// is empty), sorted; empty outside a game. <c>Vars.Names("BaseGame.")</c></summary>
    public static System.Collections.Generic.IReadOnlyList<string> Names(string prefix = "")
    {
        if (!(KitCore.Game?.InGame ?? false)) return Array.Empty<string>();
        var list = new System.Collections.Generic.List<string>();
        foreach (var n in KitCore.G.VarNames()) if (n.StartsWith(prefix ?? "", StringComparison.Ordinal)) list.Add(n);
        list.Sort(StringComparer.Ordinal);
        return list;
    }

    /// <summary>A variable's value: a bool, a double (every number), a string, or null when there is none.</summary>
    public static object Get(string name) => Has(name) ? KitCore.G.GetVar(name) : null;

    /// <summary>A true/false variable (a number is true when it isn't 0).</summary>
    public static bool Bool(string name, bool fallback = false) => Get(name) switch
    {
        bool b => b,
        double d => d != 0,
        string s => bool.TryParse(s, out var b) ? b : fallback,
        _ => fallback,
    };

    /// <summary>A whole-number variable (rounded when it holds a fraction).</summary>
    public static int Int(string name, int fallback = 0) => Get(name) switch
    {
        double d => (int)Math.Round(d),
        bool b => b ? 1 : 0,
        string s => int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var i) ? i : fallback,
        _ => fallback,
    };

    /// <summary>A number variable.</summary>
    public static double Number(string name, double fallback = 0) => Get(name) switch
    {
        double d => d,
        bool b => b ? 1 : 0,
        string s => double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : fallback,
        _ => fallback,
    };

    /// <summary>A text variable (other kinds as text).</summary>
    public static string Text(string name, string fallback = "") => Get(name) switch
    {
        null => fallback,
        string s => s,
        bool b => b ? "true" : "false",
        double d => d.ToString(CultureInfo.InvariantCulture),
        var o => o.ToString(),
    };

    /// <summary>Sets a variable (a bool, a number or a text), as an instruction in the game's script would. The game's
    /// rules that watch it are checked at the game's next step, as after any instruction.</summary>
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    public static void Set(string name, object value) => Write(System.Reflection.Assembly.GetCallingAssembly(), name, value);

    static void Write(System.Reflection.Assembly caller, string name, object value)
    {
        if (string.IsNullOrEmpty(name)) throw new ArgumentException("a variable needs a name", nameof(name));
        if (!(KitCore.Game?.InGame ?? false)) throw new InvalidOperationException($"Vars.Set(\"{name}\"): there is no game running (variables exist only in a game).");
        object v = value switch
        {
            null => throw new ArgumentNullException(nameof(value), $"Vars.Set(\"{name}\", null): a variable can't be set to null."),
            bool b => b,
            string s => s,
            sbyte or byte or short or ushort or int or uint or long or ulong or float or double or decimal => Convert.ToDouble(value, CultureInfo.InvariantCulture),
            Enum e => e.ToString(),
            _ => throw new ArgumentException($"Vars.Set(\"{name}\"): a {value.GetType().Name} can't be a variable (use a bool, a number or a text).", nameof(value)),
        };
        KitCore.G.SetVar(name, v);
        if (!KitCore.G.IsDeclared(name))
        {
            var owner = KitCore.OwnerOf(caller);
            lock (Undeclared)
                if (owner != null && Undeclared.Add(name))
                    owner.Log.Warn($"Vars.Set(\"{name}\"): the game's data doesn't declare this variable, so saves won't keep it. Declare it in the editor (Variables), or keep the mod's own data with Saved.");
        }
    }

    static readonly System.Collections.Generic.HashSet<string> Undeclared = new();

    /// <summary>Adds to a number variable (<c>Vars.Add("BaseGame.Budget", -5)</c>) and gives the new value.</summary>
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    public static double Add(string name, double amount)
    {
        var v = Number(name) + amount;
        Write(System.Reflection.Assembly.GetCallingAssembly(), name, v);
        return v;
    }
}
