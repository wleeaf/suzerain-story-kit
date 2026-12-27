// Story Kit (MIT). The seam between the SMK stand-in and the game: the facade's public members check their arguments as
// SMK 2.4 did and then ask the host, which the Story Kit runtime implements on Suzerain 4.0 (runtime/SmkBridge.cs).
using System.Diagnostics;
using System.Reflection;
using SuzerainModdingKit.Journal;
using SuzerainModdingKit.Report;
using SuzerainModdingKit.StoryFragments;
using SuzerainModdingKit.StoryFragments.Conversation;
using SuzerainModdingKit.StoryFragments.Decision;

namespace SuzerainModdingKit;

/// <summary>What the game does for the facade. Every member may be called on the game's main thread only.</summary>
internal interface ISmkHost
{
    void Log(SmkLogLevel level, string message);

    /// <summary>A campaign is running and its current step is known (SMK: GameFlowManager.currentStep != null).</summary>
    bool IsGameActive { get; }
    int? CurrentTurnNum { get; }
    int? CurrentStepNum { get; }
    string CurrentStoryPackName { get; }
    string CurrentStepName { get; }
    bool StoryFragmentExistsInCurrentStep(string name);
    bool ReportExistsInCurrentTurn(string name);

    /// <summary>Puts a fragment into the current step (SMK's checks are done). False: not added, the host said why.</summary>
    bool AddStoryFragment(CustomStoryFragmentData data, AddStoryFragmentOptions options);
    bool AddReport(CustomReportData data);
    bool AddConversation(string name);

    /// <summary>A variable's value: bool, double or string; null when it is not set.</summary>
    object GetVariable(string name);
    /// <summary>Sets a variable to a bool, a double or a string. False: not set (the host said why).</summary>
    bool SetVariable(string name, object value);

    string CurrentDecisionName { get; }
    IList<DecisionOptionInfo> GetDecisionOptions();
    void AddDecisionOption(string text);

    void AddJournalEntry(CustomJournalEntryData entry);

    /// <summary>A number for a character of the game (stable for the session), or null when there is none by that name.</summary>
    int? CharacterIndex(string name);
}

internal enum SmkLogLevel { Msg, Warning, Error }

/// <summary>The host the facade uses (null until the Story Kit runtime plugs the game in), and what the mods registered,
/// with the mod each thing came from.</summary>
internal static class SmkHost
{
    public static ISmkHost Current;
    /// <summary>Whether the player switched a mod off (its assembly): SMK's events don't reach it then. Set by the runtime.</summary>
    internal static Func<Assembly, bool> IsOff;

    static readonly Assembly Self = typeof(SmkHost).Assembly;

    /// <summary>Every story fragment and report constructed, in order, with the assembly that constructed it. (The
    /// base constructor records it: its own fields are set only after, so read them later.)</summary>
    internal static readonly List<(Assembly owner, object fragment)> Constructed = new();
    internal static readonly Dictionary<object, Assembly> Owners = new(ReferenceEqualityComparer.Instance);
    internal static readonly List<(Assembly owner, string name)> RegisteredVariables = new();
    internal static readonly List<(Assembly owner, string name)> RegisteredConversations = new();

    /// <summary>The first assembly on the stack that is not this one: the mod that called into SMK.</summary>
    internal static Assembly Caller()
    {
        try
        {
            var frames = new StackTrace(1, false).GetFrames();
            foreach (var f in frames)
            {
                var a = f.GetMethod()?.DeclaringType?.Assembly;
                if (a != null && a != Self) return a;
            }
        }
        catch { }
        return null;
    }

    internal static void NoteConstructed(object fragment)
    {
        var owner = Caller();
        lock (Constructed) { Owners[fragment] = owner; Constructed.Add((owner, fragment)); }
    }

    internal static void Log(SmkLogLevel level, string message)
    {
        var h = Current;
        if (h != null) { h.Log(level, message); return; }
        Console.WriteLine($"[Suzerain Modding Kit] {(level == SmkLogLevel.Msg ? "" : level.ToString().ToUpperInvariant() + " ")}{message}");
    }

    internal static void Msg(string m) => Log(SmkLogLevel.Msg, m);
    internal static void Warning(string m) => Log(SmkLogLevel.Warning, m);
    internal static void Error(string m) => Log(SmkLogLevel.Error, m);

    /// <summary>For tests: forget everything registered.</summary>
    internal static void Reset()
    {
        lock (Constructed) { Constructed.Clear(); Owners.Clear(); }
        RegisteredVariables.Clear(); RegisteredConversations.Clear();
        Variables.RegisteredVariables.Clear();
        ConversationRegistry.ResetForTests();
        Events.ResetForTests();
    }
}
