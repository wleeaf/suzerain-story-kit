// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: the Dialogue System's variables are replaced by the game's own (ISmkHost), read with the Dialogue System's
// Lua.Result conversions.
using System.Globalization;

namespace SuzerainModdingKit;

/// <summary>
/// Static interface for reading and writing game variables.
/// </summary>
public static class Variables
{
    internal static List<string> RegisteredVariables = [];

    /// <summary>
    /// Registers a game variable so Suzerain Modding Kit can save/load it.
    /// </summary>
    /// <param name="name">
    /// The name of the variable.
    /// Recommended style: PascalCaseModName.PascalCaseVariableName (eg. MyMod.MyVariable).
    /// </param>
    /// <returns>
    /// A boolean indicating whether the operation succeeded.
    /// </returns>
    public static bool Register(string name)
    {
        if (RegisteredVariables.Contains(name, StringComparer.Ordinal))
        {
            SmkHost.Warning($"The game variable '{name}' has already been registered.");
            return false;
        }

        RegisteredVariables.Add(name);
        SmkHost.RegisteredVariables.Add((SmkHost.Caller(), name));
        return true;
    }

    /// <summary>
    /// Get a bool variable. This can be a Suzerain variable or a custom variable.
    /// </summary>
    /// <param name="name">
    /// The name of the variable.
    /// </param>
    /// <returns>
    /// The value of the variable casted to a bool.
    /// </returns>
    public static bool GetBool(string name) => AsBool(Get(name));

    /// <summary>
    /// Get an int variable. This can be a Suzerain variable or a custom variable.
    /// </summary>
    /// <param name="name">
    /// The name of the variable.
    /// </param>
    /// <returns>
    /// The value of the variable casted to an int.
    /// </returns>
    public static int GetInt(string name) => AsInt(Get(name));

    /// <summary>
    /// Get a float variable. This can be a Suzerain variable or a custom variable.
    /// </summary>
    /// <param name="name">
    /// The name of the variable.
    /// </param>
    /// <returns>
    /// The value of the variable casted to a float.
    /// </returns>
    public static float GetFloat(string name) => AsFloat(Get(name));

    /// <summary>
    /// Get a string variable. This can be a Suzerain variable or a custom variable.
    /// </summary>
    /// <param name="name">
    /// The name of the variable.
    /// </param>
    /// <returns>
    /// The value of the variable casted to a string.
    /// </returns>
    public static string GetString(string name) => AsString(Get(name));

    /// <summary>
    /// Set a variable. This can be a Suzerain variable or a custom variable.
    /// </summary>
    /// <param name="name">
    /// The name of the variable.
    /// </param>
    /// <param name="value">
    /// The new value of the variable. Supported types: bool, int, float, string.
    /// </param>
    /// <returns>
    /// A boolean indicating whether the operation succeeded.
    /// </returns>
    public static bool Set(string name, object value)
    {
        object v = value switch
        {
            bool b => b,
            int i => (double)i,
            float f => (double)f,
            string s => s,
            _ => null,
        };
        if (v == null)
        {
            SmkHost.Warning($"Game variable '{name}' not set. Invalid type.");
            return false;
        }
        var host = SmkHost.Current;
        if (host == null)
        {
            // SMK threw from the Dialogue System outside a game; the stand-in says so and goes on.
            SmkHost.Warning($"Game variable '{name}' not set: the game is not running.");
            return false;
        }
        return host.SetVariable(name, v);
    }

    static object Get(string name)
    {
        if (name == null) return null;
        try { return SmkHost.Current?.GetVariable(name); }
        catch (Exception e) { SmkHost.Warning($"Game variable '{name}' could not be read: {e.Message}"); return null; }
    }

    // The Dialogue System's Lua.Result conversions (AsBool, AsInt, AsFloat, AsString).
    internal static bool AsBool(object v) => v switch
    {
        bool b => b,
        string s => string.Equals(s, "true", StringComparison.OrdinalIgnoreCase),
        _ => false,
    };

    internal static int AsInt(object v) => v switch
    {
        double d => double.IsFinite(d) ? (int)d : 0,
        string s => int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var i) ? i
            : double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var d2) && double.IsFinite(d2) ? (int)d2 : 0,
        _ => 0,
    };

    internal static float AsFloat(object v) => v switch
    {
        double d => (float)d,
        string s => float.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var f) ? f : 0f,
        _ => 0f,
    };

    internal static string AsString(object v) => v switch
    {
        null => "nil",
        bool b => b ? "true" : "false",
        double d => d.ToString(CultureInfo.InvariantCulture),
        string s => s,
        _ => v.ToString(),
    };
}
