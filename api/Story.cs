using System;
using System.Collections.Generic;
using System.Reflection;

namespace StoryKit;

/// <summary>
/// The story as it plays: where the player is, and events for what happens. Subscribe in <see cref="StoryCode.Start"/>:
/// <code>
/// Story.TurnStarted += turn => { if (Story.IsSordland &amp;&amp; turn == 3) Story.Enable("MyMod_LoanDecision"); };
/// Story.DecisionFinished += d => { if (d.Is("MyMod_LoanDecision") &amp;&amp; d.Chose(0)) Vars.Set("MyMod.LoanTaken", true); };
/// Story.LineShown += line => Log.Info($"{line.Speaker}: {line.Text}");
/// </code>
/// Every handler is fenced: one that throws is logged and the others still run.
/// </summary>
public static class Story
{
    // ---- Where the story is ----

    /// <summary>Whether a game is running (a campaign was started or loaded); false in the main menu.</summary>
    public static bool InGame => KitCore.Game?.InGame ?? false;

    /// <summary>The turn number (1 on the first turn), or 0 outside a game.</summary>
    public static int Turn => InGame ? KitCore.G.Turn : 0;

    /// <summary>The step of the turn (1 first), or 0 outside a game.</summary>
    public static int Step => InGame ? KitCore.G.StepNo : 0;

    /// <summary>The story pack being played: "StoryPack_Main" (Sordland), "StoryPack_Rizia", or another; "" outside a game.</summary>
    public static string Pack => InGame ? KitCore.G.Pack ?? "" : "";

    /// <summary>Whether the game being played is Sordland's story (the base game).</summary>
    public static bool IsSordland => Pack == "StoryPack_Main";

    /// <summary>Whether the game being played is Rizia's story (the Rizia DLC).</summary>
    public static bool IsRizia => Pack == "StoryPack_Rizia";

    // ---- Story fragments ----

    /// <summary>Makes a story fragment (a conversation, decision, bill, narration or report the game or a mod defines)
    /// available now, in the current step, as the game's own <c>Enable...</c> instructions do. Make the fragment in the
    /// editor; code only decides when. False when there is no game or no fragment of that name.</summary>
    public static bool Enable(string fragment) => InGame && !string.IsNullOrEmpty(fragment) && Fragments.Enable(fragment);

    /// <summary>Whether the player has finished that story fragment in this game.</summary>
    public static bool IsDone(string fragment) => InGame && Fragments.IsDone(fragment);

    /// <summary>Whether that story fragment is waiting for the player now (available and not done).</summary>
    public static bool IsWaiting(string fragment) => InGame && Fragments.IsWaiting(fragment);

    internal static IFragments Fragments;

    // ---- Events ----

    static readonly Hook<Action> _newGame = new("Story.NewGame"), _loaded = new("Story.GameLoaded"), _stepStarted = new("Story.StepStarted"), _evaluating = new("Story.StepEvaluating");
    static readonly Hook<Action<int>> _turnStarted = new("Story.TurnStarted"), _turnEnded = new("Story.TurnEnded");
    static readonly Hook<Action<string>> _fragmentFinished = new("Story.FragmentFinished");
    static readonly Hook<Action<Decision>> _decisionShown = new("Story.DecisionShown"), _decisionFinished = new("Story.DecisionFinished");
    static readonly Hook<Action<Bill>> _billFinished = new("Story.BillFinished");
    static readonly Hook<Action<Line>> _lineShown = new("Story.LineShown");

    /// <summary>A new campaign has started (its first step is about to be played; variables have their starting values).</summary>
    public static event Action NewGame { add => _newGame.Add(value, Assembly.GetCallingAssembly()); remove => _newGame.Remove(value); }

    /// <summary>A saved game or the last checkpoint has been loaded (variables and <see cref="Saved"/> hold the save's values).</summary>
    public static event Action GameLoaded { add => _loaded.Add(value, Assembly.GetCallingAssembly()); remove => _loaded.Remove(value); }

    /// <summary>A turn has started (after the turn's own start instructions ran, before its first step); the argument is
    /// the turn number. Comes for turn 1 of a new game too; a loaded game's turn has already started.</summary>
    public static event Action<int> TurnStarted { add => _turnStarted.Add(value, Assembly.GetCallingAssembly()); remove => _turnStarted.Remove(value); }

    /// <summary>A turn has ended (the story moves on to the next); the argument is the turn that ended.</summary>
    public static event Action<int> TurnEnded { add => _turnEnded.Add(value, Assembly.GetCallingAssembly()); remove => _turnEnded.Remove(value); }

    /// <summary>A step has started: once per step (<see cref="Turn"/> and <see cref="Step"/> say which), before its story
    /// fragments are offered. The place to <see cref="Enable"/> a fragment or set the variables that gate one.</summary>
    public static event Action StepStarted { add => _stepStarted.Add(value, Assembly.GetCallingAssembly()); remove => _stepStarted.Remove(value); }

    /// <summary>The game is about to check the current step for fragments to offer (it does at the step's start and
    /// again after every finished fragment, so this comes many times a step). For rules that must hold before every
    /// check; most mods want <see cref="StepStarted"/>.</summary>
    public static event Action StepEvaluating { add => _evaluating.Add(value, Assembly.GetCallingAssembly()); remove => _evaluating.Remove(value); }

    /// <summary>The player finished a story fragment (a conversation, decision, bill, ...); the argument is its name.</summary>
    public static event Action<string> FragmentFinished { add => _fragmentFinished.Add(value, Assembly.GetCallingAssembly()); remove => _fragmentFinished.Remove(value); }

    /// <summary>A decision is on screen (<see cref="Decision.Chosen"/> is null).</summary>
    public static event Action<Decision> DecisionShown { add => _decisionShown.Add(value, Assembly.GetCallingAssembly()); remove => _decisionShown.Remove(value); }

    /// <summary>The player chose an option of a decision (<see cref="Decision.Chosen"/>). The option's own instruction has
    /// not run yet when this comes; it runs right after.</summary>
    public static event Action<Decision> DecisionFinished { add => _decisionFinished.Add(value, Assembly.GetCallingAssembly()); remove => _decisionFinished.Remove(value); }

    /// <summary>The player signed or vetoed a bill (<see cref="Bill.Signed"/>).</summary>
    public static event Action<Bill> BillFinished { add => _billFinished.Add(value, Assembly.GetCallingAssembly()); remove => _billFinished.Remove(value); }

    /// <summary>A line of a conversation, a narration or the prologue is on screen.</summary>
    public static event Action<Line> LineShown { add => _lineShown.Add(value, Assembly.GetCallingAssembly()); remove => _lineShown.Remove(value); }

    // ---- The runtime fires them ----

    internal static void FireNewGame() { Saved.Forget(); _newGame.Fire(h => h()); }
    internal static void FireGameLoaded() { Saved.Forget(); _loaded.Fire(h => h()); }
    internal static void FireTurnStarted(int turn) => _turnStarted.Fire(h => h(turn));
    internal static void FireTurnEnded(int turn) => _turnEnded.Fire(h => h(turn));
    internal static void FireStepStarted() => _stepStarted.Fire(h => h());
    internal static void FireStepEvaluating() => _evaluating.Fire(h => h());
    internal static void FireFragmentFinished(string name) => _fragmentFinished.Fire(h => h(name));
    internal static void FireDecisionShown(Decision d) => _decisionShown.Fire(h => h(d));
    internal static void FireDecisionFinished(Decision d) => _decisionFinished.Fire(h => h(d));
    internal static void FireBillFinished(Bill b) => _billFinished.Fire(h => h(b));
    internal static void FireLineShown(Line l) => _lineShown.Fire(h => h(l));
    internal static bool WantsLines => _lineShown.Any;
}

internal interface IFragments
{
    bool Enable(string name);
    bool IsDone(string name);
    bool IsWaiting(string name);
}

/// <summary>A decision the player is shown or has answered.</summary>
public sealed class Decision
{
    /// <summary>The decision's name in the game's data (as in the editor), like <c>"Decision_Turn03_Budget"</c>.</summary>
    public string Name { get; }
    /// <summary>Its title, as shown.</summary>
    public string Title { get; }
    /// <summary>Its options, in order (also those the player couldn't pick because their condition failed).</summary>
    public IReadOnlyList<DecisionOption> Options { get; }
    /// <summary>The option the player chose; null while the decision is only shown.</summary>
    public DecisionOption Chosen { get; }

    internal Decision(string name, string title, IReadOnlyList<DecisionOption> options, DecisionOption chosen)
    { Name = name ?? ""; Title = title ?? ""; Options = options ?? Array.Empty<DecisionOption>(); Chosen = chosen; }

    /// <summary>Whether this is the decision of that name.</summary>
    public bool Is(string name) => string.Equals(Name, name, StringComparison.Ordinal);

    /// <summary>Whether the player chose the option at that place (0 = the first).</summary>
    public bool Chose(int index) => Chosen != null && Chosen.Index == index;

    /// <summary>Whether the player chose the option with that text (exactly as written in the data).</summary>
    public bool Chose(string text) => Chosen != null && string.Equals(Chosen.Text, text, StringComparison.Ordinal);

    /// <inheritdoc/>
    public override string ToString() => Chosen == null ? Name : $"{Name}: {Chosen}";
}

/// <summary>An option of a decision.</summary>
public sealed class DecisionOption
{
    /// <summary>Its place among the decision's options (0 = the first).</summary>
    public int Index { get; }
    /// <summary>Its text as written in the data.</summary>
    public string Text { get; }
    /// <summary>Its condition in the game's script ("" = always there).</summary>
    public string Condition { get; }
    /// <summary>Its instruction in the game's script ("" = none).</summary>
    public string Instruction { get; }

    internal DecisionOption(int index, string text, string condition, string instruction)
    { Index = index; Text = text ?? ""; Condition = condition ?? ""; Instruction = instruction ?? ""; }

    /// <inheritdoc/>
    public override string ToString() => $"{Index}: {Text}";
}

/// <summary>A bill the player signed or vetoed.</summary>
public sealed class Bill
{
    /// <summary>The bill's name in the game's data.</summary>
    public string Name { get; }
    /// <summary>Its title, as shown.</summary>
    public string Title { get; }
    /// <summary>True when signed, false when vetoed.</summary>
    public bool Signed { get; }

    internal Bill(string name, string title, bool signed) { Name = name ?? ""; Title = title ?? ""; Signed = signed; }

    /// <summary>Whether this is the bill of that name.</summary>
    public bool Is(string name) => string.Equals(Name, name, StringComparison.Ordinal);

    /// <inheritdoc/>
    public override string ToString() => $"{Name}: {(Signed ? "signed" : "vetoed")}";
}

/// <summary>A line on screen in a conversation, a narration or the prologue.</summary>
public sealed class Line
{
    /// <summary>Who says it: the speaker's name in the game's data, to match on ("Narrator", a character's name in
    /// the editor), or "" when the line has no speaker.</summary>
    public string Speaker { get; }
    /// <summary>The speaker's name as the game shows it ("Hugo Sloane"); "" when none.</summary>
    public string SpeakerName { get; }
    /// <summary>The text, with the game's variables filled in.</summary>
    public string Text { get; }
    /// <summary>Whether the player says it (a response the player picked).</summary>
    public bool IsPlayer { get; }
    /// <summary>The line's id in the game's data (the editor shows it), unique in the story.</summary>
    public string Id { get; }
    /// <summary>Where it is: "conversation", "narration" or "prologue" (the prologue and epilogue).</summary>
    public string Kind { get; }
    /// <summary>Whether the game moves past this line by itself at once, so the player hardly sees it: its "Skip Read
    /// Text" option, for a conversation line the player has read before. Only conversation lines: narrations and the
    /// prologue move on by themselves after the reading time, and theirs is always false. A text-to-speech or
    /// translation mod leaves these out.</summary>
    public bool AutoAdvanced { get; }

    internal Line(string speaker, string speakerName, string text, bool isPlayer, string id, string kind, bool autoAdvanced = false)
    { Speaker = speaker ?? ""; SpeakerName = speakerName ?? ""; Text = text ?? ""; IsPlayer = isPlayer; Id = id ?? ""; Kind = kind ?? "conversation"; AutoAdvanced = autoAdvanced; }

    /// <inheritdoc/>
    public override string ToString() => string.IsNullOrEmpty(Speaker) ? Text : $"{Speaker}: {Text}";
}
