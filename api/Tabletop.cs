using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace StoryKit.Tabletop;

/// <summary>A move: from a place to a place, by their numbers. <paramref name="From"/> is -1 when a new piece is put
/// down. <paramref name="Choice"/> tells moves between the same two places apart (<see cref="TableGame.ChoiceName"/>).</summary>
public readonly record struct Move(int From, int To, int Choice = 0);

/// <summary>How a game ended.</summary>
/// <param name="Winner">The side that won (0 moves first, 1 second), or null: nobody.</param>
/// <param name="How">In a word or two.</param>
public sealed record Ending(int? Winner, string How);

/// <summary>
/// The rules of a game two sides play on a board, everything in the open and in turns. Derive from it to teach the kit a
/// game: <see cref="Table"/> then puts it on a table in a 3D scene, and <see cref="Opponent"/> plays it.
/// </summary>
public abstract class TableGame
{
    /// <summary>How many places the board has; they are numbered from 0.</summary>
    public abstract int Places { get; }
    /// <summary>What a place is called.</summary>
    public virtual string PlaceName(int place) => place.ToString();
    /// <summary>The name of the piece on a place, or null.</summary>
    public abstract string At(int place);
    /// <summary>Whose turn it is: 0 or 1. It may stay the same after a move (a piece that goes on taking).</summary>
    public abstract int Turn { get; }
    /// <summary>Every move the side to move may make; none when it can't.</summary>
    public abstract IReadOnlyList<Move> Moves { get; }
    /// <summary>Makes one of <see cref="Moves"/>.</summary>
    public abstract void Play(Move move);
    /// <summary>Takes the last move back.</summary>
    public abstract void Back();
    /// <summary>How many moves were made.</summary>
    public abstract int Played { get; }
    /// <summary>How it ended, or null while it goes on.</summary>
    public abstract Ending Over { get; }
    /// <summary>Another of the same, to think ahead in: it may leave out moves already made that no longer matter.</summary>
    public abstract TableGame Copy();
    /// <summary>What the player is asked when several moves go between the same two places.</summary>
    public virtual string ChoiceName(Move move) => move.Choice.ToString();

    // ---- For the computer opponent
    /// <summary>How good the position is for the side to move, in points of your own (it stays well under a million).</summary>
    public virtual int Score() => 0;
    /// <summary>How promising a move looks at a glance: the higher, the earlier it is looked into. Good guesses make the
    /// opponent see further in the same time. It adds up to 999 of its own from what it has learned.</summary>
    public virtual int Promise(Move move) => 0;
    /// <summary>Whether a move must be followed before the position can be judged (it takes something, or answers a
    /// threat that can't be ignored).</summary>
    public virtual bool Forcing(Move move) => false;
    /// <summary>A number for the position, the same whenever it comes again (0: none), so it is looked into once.</summary>
    public virtual ulong Key => 0;
}

/// <summary>
/// A computer opponent for any <see cref="TableGame"/>: it looks ahead move by move, as far as its depth and time allow.
/// </summary>
public sealed class Opponent
{
    /// <summary>How many moves ahead it looks, at most.</summary>
    public int Depth = 4;
    /// <summary>How long it thinks, at most.</summary>
    public double Seconds = 2;
    /// <summary>How much worse than the best a move may be, in the game's points, and still be played now and then: 0
    /// always plays the best it sees; more makes it weaker, and different every time.</summary>
    public int Looseness;
    /// <summary>Where its chances come from (give it a seed for the same game every time).</summary>
    public Random Chance = new();

    const int Win = 1_000_000, Far = 2_000_000;
    const int Slots = 1 << 18, LongestLine = 24;

    /// <summary>What the last search saw: how far it looked, how many positions, and how good it thinks it stands.</summary>
    public (int Depth, long Positions, int Score) Last { get; private set; }

    /// <summary>Thinks on another thread. The move, or null when it was stopped.</summary>
    public async Task<Move?> Choose(TableGame game, CancellationToken stop = default)
    {
        var copy = game.Copy();
        return await Task.Run(() => Think(copy, stop));
    }

    /// <summary>Thinks here and now; the game stays as it is.</summary>
    public Move? Think(TableGame game, CancellationToken stop = default)
    {
        game = game.Copy();   // stopped in the middle of a line, it is left there
        var moves = game.Moves.ToArray(); if (moves.Length == 0) return null;
        var s = new Search { Game = game, Stop = stop, Until = Environment.TickCount64 + (long)(Seconds * 1000), Seen = new Entry[game.Key == 0 ? 0 : Slots] };
        var scores = new int[moves.Length]; int depthDone = 0;
        moves = moves.OrderByDescending(game.Promise).ToArray();
        try
        {
            for (int depth = 1; depth <= Math.Max(1, Depth); depth++)
            {
                var now = new int[moves.Length]; int best = -Far;
                for (int i = 0; i < moves.Length; i++)
                {
                    // Every move within the looseness gets its true score; the rest only need to be known as worse.
                    int low = best == -Far ? -Far : Math.Max(-Far, best - Looseness - 1);
                    now[i] = s.After(moves[i], depth - 1, low, Far, 1); best = Math.Max(best, now[i]);
                }
                var order = Enumerable.Range(0, moves.Length).OrderByDescending(i => now[i]).ToArray();   // stable: equals stay in place
                moves = order.Select(i => moves[i]).ToArray(); scores = order.Select(i => now[i]).ToArray(); depthDone = depth;
                s.CanStop = true; if (moves.Length == 1 || Math.Abs(scores[0]) > Win - 1000) break;
            }
        }
        catch (OperationCanceledException) { }
        if (stop.IsCancellationRequested) return null;
        Last = (depthDone, s.Positions, scores[0]);
        int pick = 0;
        if (Looseness > 0 && scores[0] < Win - 1000)
        {
            var near = Enumerable.Range(0, moves.Length).Where(i => scores[i] >= scores[0] - Looseness).ToArray();
            var weight = near.Select(i => Math.Exp(-3.0 * (scores[0] - scores[i]) / Looseness)).ToArray(); double at = Chance.NextDouble() * weight.Sum();
            foreach (var (i, w) in near.Zip(weight)) { pick = i; if ((at -= w) <= 0) break; }
        }
        return moves[pick];
    }

    struct Entry { public ulong Key; public int Score; public Move Best; public sbyte Depth; public byte Kind; }   // kind: 1 exact, 2 at least, 3 at most

    sealed class Search
    {
        public TableGame Game; public CancellationToken Stop; public long Until, Positions; public bool CanStop; public Entry[] Seen; public readonly Dictionary<Move, int> Good = new();

        public int After(Move m, int depth, int low, int high, int line)
        {
            int side = Game.Turn; Game.Play(m);
            int v = Game.Turn == side ? Look(depth, low, high, line) : -Look(depth, -high, -low, line);
            Game.Back(); return v;
        }

        int Look(int depth, int low, int high, int line)
        {
            // The first depth is always finished, so there is a move whatever the time.
            if ((++Positions & 255) == 0 && (Stop.IsCancellationRequested || CanStop && Environment.TickCount64 > Until)) throw new OperationCanceledException();
            if (Game.Over is { } end) return end.Winner == null ? 0 : end.Winner == Game.Turn ? Win - line : line - Win;   // sooner is better
            var moves = Game.Moves; int best = -Far; bool quiet = depth <= 0;
            if (quiet)
            {
                if (line > LongestLine + 12) return Game.Score();
                bool all = true; foreach (var m in moves) if (!Game.Forcing(m)) { all = false; break; }
                // It may leave the forcing moves be, unless it has nothing else.
                if (!all || line > LongestLine) { best = Game.Score(); if (best >= high) return best; low = Math.Max(low, best); }
            }
            ulong key = Seen.Length > 0 && !quiet ? Game.Key : 0; int slot = (int)(key & (ulong)(Slots - 1)); Move first = new(-9, -9); int lowWas = low;
            if (key != 0 && Seen[slot] is { } e && e.Key == key)
            {
                first = e.Best; int v = e.Score;
                if (e.Depth >= depth && Math.Abs(v) < Win - 1000 && (e.Kind == 1 || e.Kind == 2 && v >= high || e.Kind == 3 && v <= low)) return v;
            }
            var order = new (int promise, Move move)[moves.Count]; int n = 0;
            foreach (var m in moves) if (!quiet || Game.Forcing(m)) order[n++] = (m == first ? int.MinValue : -Game.Promise(m) - (quiet ? 0 : Math.Min(999, Good.GetValueOrDefault(m))), m);
            Array.Sort(order, 0, n, ByPromise.One); Move bestMove = first;
            for (int i = 0; i < n; i++)
            {
                int v = After(order[i].move, depth - 1, low, high, line + 1);
                if (v > best) { best = v; bestMove = order[i].move; } if (v > low) low = v; if (low >= high) { if (!quiet) Good[order[i].move] = Good.GetValueOrDefault(order[i].move) + depth * depth; break; }
            }
            if (key != 0) Seen[slot] = new Entry { Key = key, Score = best, Best = bestMove, Depth = (sbyte)depth, Kind = (byte)(best >= high ? 2 : best > lowWas ? 1 : 3) };
            return best;
        }
    }
    sealed class ByPromise : IComparer<(int promise, Move move)>
    {
        public static readonly ByPromise One = new();
        public int Compare((int promise, Move move) a, (int promise, Move move) b) { int c = a.promise.CompareTo(b.promise); if (c == 0) c = a.move.From.CompareTo(b.move.From); if (c == 0) c = a.move.To.CompareTo(b.move.To); return c != 0 ? c : a.move.Choice.CompareTo(b.move.Choice); }
    }
}

/// <summary>A move that was made on a <see cref="Table"/>.</summary>
/// <param name="Move">The move.</param><param name="Side">Who made it.</param><param name="Piece">The piece that moved (or was put down).</param>
/// <param name="Taken">What it took, or null.</param><param name="Number">Which move of the game it was, from 1.</param>
public sealed record MoveMade(Move Move, int Side, string Piece, string Taken, int Number);

/// <summary>
/// A <see cref="TableGame"/> on a table in a 3D scene: it sets the pieces out as copies of objects of the file, lets the
/// player move them with the mouse, moves them for the opponent, and takes what is taken off the board.
/// <code>
/// var table = new Table(scene, new MyGame(), place => new Spot(place % 3 * 0.1, place / 3 * 0.1, 0.8)) { Board = "board" };
/// table.Players[1] = new Opponent { Depth = 6 };
/// var end = await table.Play();
/// scene.End(end.Winner == 0 ? "won" : "lost");
/// </code>
/// </summary>
public sealed class Table
{
    /// <summary>The game being played.</summary>
    public TableGame Game { get; }
    /// <summary>Who plays each side: an opponent, or null for the player at the screen.</summary>
    public Opponent[] Players { get; } = new Opponent[2];
    /// <summary>The hand that moves each side's pieces; null: they move by themselves.</summary>
    public Hand[] Hands { get; } = new Hand[2];
    /// <summary>The object of the file to copy for a piece, by the piece's name (its own name, unless you say otherwise).
    /// The object itself is hidden.</summary>
    public Func<string, string> Model = piece => piece;
    /// <summary>The object that is the board: where a click on an empty place lands.</summary>
    public string Board;
    /// <summary>Turns every piece around, in degrees (the board seen from the other side).</summary>
    public double Turned;
    /// <summary>Where a taken piece goes: given the side that lost it and how many it had lost before. Null, or no
    /// answer: it leaves the scene.</summary>
    public Func<int, int, Spot?> Taken;
    /// <summary>How long a move takes, and how high a piece is lifted (null: a little under the distance between places).</summary>
    public double MoveSeconds = 0.5;
    /// <summary>See <see cref="MoveSeconds"/>.</summary>
    public double? Lift;
    /// <summary>The least time an opponent takes, so its moves can be followed. It can be another for each move: set it when
    /// <see cref="Thinking"/> begins.</summary>
    public double LeastThinking = 0.8;
    /// <summary>The marks: where the chosen piece can go, what it can take, and the last move ("" for none).</summary>
    public string GoColour = "#8fc98acc", TakeColour = "#d9694fcc", LastColour = "#d8b25a70";
    /// <summary>What the player is asked when a move leaves a choice.</summary>
    public string ChoiceQuestion = "";

    /// <summary>A move was made, by either side, and the pieces stand.</summary>
    public event Action<MoveMade> Moved;
    /// <summary>An opponent begins to think (true) or has moved (false).</summary>
    public event Action<bool> Thinking;

    readonly Scene3D _scene; readonly Func<int, Spot> _where; readonly double _apart;
    readonly Dictionary<int, (string name, SceneObject piece)> _on = new();
    readonly List<(string name, int side, SceneObject piece)> _off = new();
    readonly List<SceneObject> _marks = new(), _last = new();
    readonly Stack<MoveMade> _made = new();
    int _chosen = -1; bool _asking, _undoing; TaskCompletionSource<Move?> _person; CancellationTokenSource _think; Ending _stopped; bool _started;

    /// <summary>A game on a table.</summary>
    /// <param name="where">Where each place is in the scene (where the origin of a piece on it goes).</param>
    public Table(Scene3D scene, TableGame game, Func<int, Spot> where)
    {
        _scene = scene ?? throw new ArgumentNullException(nameof(scene)); Game = game ?? throw new ArgumentNullException(nameof(game)); _where = where ?? throw new ArgumentNullException(nameof(where));
        _apart = double.MaxValue; for (int i = 0; i < game.Places; i++) for (int k = i + 1; k < game.Places; k++) _apart = Math.Min(_apart, where(i).To(where(k)));
        if (_apart <= 0) throw new ArgumentException("Two places of the board are in the same spot.");
    }

    /// <summary>Sets out the pieces as the game has them.</summary>
    public void Set()
    {
        if (_started) return; _started = true;
        if (Board != null) { var b = _scene[Board]; b.Brightens = false; }
        _ = Settle(null, 0);
        _scene.Clicked += Clicked;
    }

    /// <summary>Pieces that were put down in a hurry: each a little off the middle of its place, and turned a little.
    /// Set them out first (<see cref="Set"/>); <see cref="Straighten"/> puts them right.</summary>
    /// <param name="off">How far at most, as a part of the distance between places.</param><param name="turned">At most, in degrees.</param>
    public void Untidy(double off = .19, double turned = 25, Random chance = null)
    {
        Set(); chance ??= new Random();
        foreach (var (place, p) in _on)
        {
            double a = chance.NextDouble() * Math.PI * 2, r = (.45 + .55 * chance.NextDouble()) * off * _apart; p.piece.Place = _where(place) + new Spot(Math.Cos(a) * r, Math.Sin(a) * r, 0);
            p.piece.Turn = Turned + (chance.NextDouble() * 2 - 1) * turned;
        }
    }

    /// <summary>A hand goes over the pieces on these places, in this order, and sets each in the middle with a light touch.
    /// Whatever is left when <paramref name="stop"/> comes slides there by itself. Done when all of them stand right.</summary>
    /// <param name="touched">Called as each is set right, with its place.</param>
    public async Task Straighten(Hand hand, IEnumerable<int> places, CancellationToken stop = default, Action<int> touched = null)
    {
        Set(); var all = places.Where(_on.ContainsKey).ToList(); int i = 0;
        for (; i < all.Count && hand != null && !stop.IsCancellationRequested; i++)
        {
            var piece = _on[all[i]].piece; double lift = .02; foreach (var (_, o) in _on.Values) if (o != piece && Between(hand.Grip.Place, piece.Place, o.Place)) lift = Math.Max(lift, o.Height * .9);
            await hand.Nudge(piece, _where(all[i]), Turned, lift); touched?.Invoke(all[i]);
        }
        var rest = new List<Task>(); for (; i < all.Count; i++) { var p = _on[all[i]].piece; p.Turn = Turned; rest.Add(p.MoveTo(_where(all[i]), .25)); }
        foreach (var r in rest) await r; hand?.Back(lift: Clear(hand.Grip.Place, hand.Rest));
    }
    bool Between(Spot from, Spot to, Spot at)
    {
        double dx = to.X - from.X, dy = to.Y - from.Y, all = dx * dx + dy * dy; if (all <= _apart * _apart * 1.2) return false; double k = ((at.X - from.X) * dx + (at.Y - from.Y) * dy) / all; if (k is < 0 or > 1) return false;
        double x = from.X + dx * k - at.X, y = from.Y + dy * k - at.Y; return x * x + y * y < _apart * _apart * .3;
    }

    /// <summary>Plays the game to its end, and says how it ended.</summary>
    public async Task<Ending> Play()
    {
        try
        {
            Set();
            while (true)
            {
                if ((_stopped ?? Game.Over) is { } end) { Choose(-1); Offer(false); return end; }
                int side = Game.Turn; Move? m;
                if (Players[side] is { } who)
                {
                    using var think = _think = CancellationTokenSource.CreateLinkedTokenSource(_scene.Closed); Thinking?.Invoke(true);
                    var least = _scene.Wait(LeastThinking); m = await who.Choose(Game, think.Token); if (m != null) await least; _think = null; Thinking?.Invoke(false);
                    if (_stopped != null) continue;
                }
                else { _person = new(); Offer(true); m = await _person.Task; _person = null; Offer(false); }
                if (m is { } move) await Make(move);
            }
        }
        catch (Exception e) { _scene.Fail(e); throw; }
    }

    /// <summary>Whether the player can take a move back now: it is their turn, and they have made one.</summary>
    public bool CanTakeBack => _person != null && !_asking && !_undoing && _made.Any(x => x.Side == Game.Turn);

    /// <summary>Takes back the player's last move, and what was answered to it.</summary>
    public void TakeBack()
    {
        if (!CanTakeBack) return; int side = Game.Turn; Choose(-1);
        if (Hands[0] != null || Hands[1] != null) { Offer(false); ByHand(side); return; }
        // Back to the start of the player's last turn, all the moves of it.
        do { Game.Back(); _made.Pop(); } while (_made.Any(x => x.Side == side) && !(Game.Turn == side && (_made.Count == 0 || _made.Peek().Side != side)));
        MarkLast(); var p = _person; _ = Then(Settle(null, MoveSeconds), () => p.TrySetResult(null)); Offer(false);
    }
    /// <summary>Move by move, each by the hand that made it.</summary>
    async void ByHand(int side)
    {
        try
        {
            var p = _person; _undoing = true;
            do { Game.Back(); var was = _made.Pop(); MarkLast(); await Settle(null, MoveSeconds, was.Side); } while (_made.Any(x => x.Side == side) && !(Game.Turn == side && (_made.Count == 0 || _made.Peek().Side != side)));
            _undoing = false; p.TrySetResult(null);
        }
        catch (Exception e) { _scene.Fail(e); }
    }
    static async Task Then(Task t, Action done) { await t; done(); }

    /// <summary>Ends the game here (somebody gives up, or both agree).</summary>
    public void Stop(Ending how) { if (_stopped != null || how == null) return; _stopped = how; _think?.Cancel(); _person?.TrySetResult(null); }

    // ---- the player's hand
    SceneObject Piece(int place) => _on.TryGetValue(place, out var p) ? p.piece : null;

    /// <summary>What can be clicked now: the pieces that can move, and, with one chosen, where it can go.</summary>
    void Offer(bool on)
    {
        var moves = on && _stopped == null ? Game.Moves : Array.Empty<Move>(); var from = moves.Select(m => m.From).ToHashSet(); var to = moves.Where(m => m.From == _chosen).Select(m => m.To).ToHashSet();
        foreach (var (place, p) in _on) p.piece.Clickable = from.Contains(place) || to.Contains(place) && Shows;
        if (Board != null) _scene[Board].Clickable = on && (Shows || from.Contains(-1));
    }
    bool Shows => _chosen >= 0;

    void Choose(int place)
    {
        if (_chosen >= 0 && Piece(_chosen) is { } was) was.Bright = false;
        foreach (var m in _marks) m.Remove(); _marks.Clear(); _chosen = place; if (place < 0) return;
        Piece(place).Bright = true; Mark(_marks, place, GoColour, .47, .88);
        foreach (var to in Game.Moves.Where(m => m.From == place).Select(m => m.To).Distinct())
            if (Game.At(to) != null) Mark(_marks, to, TakeColour, .47, .8); else Mark(_marks, to, GoColour, .17, 0);
    }
    void Mark(List<SceneObject> into, int place, string colour, double size, double hole) { if (colour != "") into.Add(_scene.Disc(_where(place) + new Spot(0, 0, _apart * .012), _apart * size, colour, hole)); }
    void MarkLast() { foreach (var m in _last) m.Remove(); _last.Clear(); if (_made.Count == 0) return; var l = _made.Peek().Move; if (l.From >= 0) Mark(_last, l.From, LastColour, .47, .88); Mark(_last, l.To, LastColour, .47, .88); }

    async void Clicked(SceneClick c) { try { await Hand(c); } catch (Exception e) { _scene.Fail(e); } }

    async Task Hand(SceneClick c)
    {
        if (_person == null || _asking || _undoing) return;
        int place = -1;
        foreach (var (p, o) in _on) if (o.piece == c.Object) place = p;
        if (place < 0)
        {
            if (Board == null || c.Object.Name != Board) return;
            double near = _apart * .71; for (int i = 0; i < Game.Places; i++) { var d = _where(i) - c.At; double far = Math.Sqrt(d.X * d.X + d.Y * d.Y); if (far < near) { near = far; place = i; } }
        }
        var moves = Game.Moves.Where(m => m.To == place && m.From == (Shows ? _chosen : -1)).ToArray();
        if (moves.Length == 0) { Choose(place >= 0 && place != _chosen && Game.Moves.Any(m => m.From == place) ? place : -1); Offer(true); return; }
        var pick = moves[0]; var person = _person;
        if (moves.Length > 1)
        {
            _asking = true; int i = await _scene.Ask(ChoiceQuestion, moves.Select(Game.ChoiceName).ToArray()); _asking = false; pick = moves[i];
            if (_person != person) return;
        }
        Choose(-1); person.TrySetResult(pick);
    }

    // ---- moving the pieces
    async Task Make(Move m)
    {
        int side = Game.Turn; var name = m.From >= 0 ? Game.At(m.From) : null; var before = Enumerable.Range(0, Game.Places).Select(Game.At).ToArray();
        Game.Play(m); name ??= Game.At(m.To);
        // What it took: a piece that was somewhere and now is nowhere.
        var gone = before.Where((p, i) => p != null && i != m.From && Game.At(i) != p).ToList(); for (int i = 0; i < before.Length; i++) if (i != m.To && Game.At(i) is { } p && before[i] != p) gone.Remove(p);
        var made = new MoveMade(m, side, name, gone.FirstOrDefault(), Game.Played); _made.Push(made);
        await Settle(m, MoveSeconds, side); MarkLast(); Moved?.Invoke(made);
    }

    /// <summary>Brings the pieces to where the game has them: those that can go there do, the rest leave or are new.</summary>
    async Task Settle(Move? by, double seconds, int side = 0)
    {
        var going = new List<Task>(); var after = new List<Action>(); double lift = Lift ?? _apart * .8;
        var want = new Dictionary<int, string>(); for (int i = 0; i < Game.Places; i++) if (Game.At(i) is { } p) want[i] = p;
        var loose = new List<(int from, string name, SceneObject piece)>();
        foreach (var (place, p) in _on.ToArray()) if (by?.From == place || !want.TryGetValue(place, out var w) || w != p.name || by?.To == place) { loose.Add((place, p.name, p.piece)); _on.Remove(place); }
        var hand = seconds > 0 ? Hands[side] : null; var jobs = new List<(SceneObject piece, Spot to)>();
        void Go(SceneObject o, Spot to, double high) { if (hand != null) jobs.Add((o, to)); else going.Add(seconds <= 0 ? Put(o, to) : o.MoveTo(to, seconds, high)); }
        Task Put(SceneObject o, Spot to) { o.Place = to; return Task.CompletedTask; }
        if (by is { From: >= 0 } b && loose.FindIndex(l => l.from == b.From) is >= 0 and var k)
        {
            var (_, name, piece) = loose[k]; loose.RemoveAt(k); Go(piece, _where(b.To), lift);
            if (want[b.To] == name) _on[b.To] = (name, piece); else { _on[b.To] = (want[b.To], New(want[b.To], b.To, false)); var fresh = _on[b.To].piece; after.Add(() => { piece.Remove(); fresh.Visible = true; }); }   // it became another
        }
        foreach (var (place, name) in want)
        {
            if (_on.ContainsKey(place)) continue;
            int i = loose.FindIndex(l => l.name == name);
            if (i >= 0) { _on[place] = (name, loose[i].piece); Go(loose[i].piece, _where(place), lift); loose.RemoveAt(i); continue; }
            i = by == null ? _off.FindLastIndex(o => o.name == name) : -1;   // a move taken back brings it back
            if (i >= 0) { _on[place] = (name, _off[i].piece); Go(_off[i].piece, _where(place), lift * 2); _off.RemoveAt(i); continue; }
            _on[place] = (name, New(name, place, true));
        }
        foreach (var (_, name, piece) in loose)
        {
            piece.Clickable = false; int lost = 1 - side;
            if (by != null && Taken?.Invoke(lost, _off.Count(o => o.side == lost)) is { } to) { _off.Add((name, lost, piece)); if (hand != null) jobs.Insert(0, (piece, to)); else Go(piece, to, lift * 2); }
            else after.Add(piece.Remove);
        }
        foreach (var g in going) await g;
        if (hand is { CanExchange: true } && by is { From: >= 0 } m && jobs.Count == 2 && jobs[1].to is var goes && jobs[0].piece.Place.To(goes) < _apart * .4)
        {
            // What is taken stands where the piece goes: the hand brings the piece, and changes the one for the other.
            var ((lost, aside), (own, _)) = (jobs[0], jobs[1]); jobs.Clear(); await hand.Take(own, lift: Clear(hand.Grip.Place, own.Place, own)); await hand.Exchange(lost, goes, Over(own, goes)); await hand.Put(aside, Over(lost, aside) + _apart * .4); hand.Back(lift: Clear(hand.Grip.Place, hand.Rest));
        }
        foreach (var (piece, to) in jobs) { await hand.Take(piece, lift: Clear(hand.Grip.Place, piece.Place, piece)); await hand.Put(to, Over(piece, to)); }
        if (jobs.Count > 0) hand.Back(lift: Clear(hand.Grip.Place, hand.Rest));
        foreach (var a in after) a();
    }

    /// <summary>How high an empty hand goes from one place to another: a hand is wide, so over all that stands near its way.</summary>
    double Clear(Spot from, Spot to, SceneObject except = null)
    {
        double dx = to.X - from.X, dy = to.Y - from.Y, all = dx * dx + dy * dy, most = 0;
        foreach (var o in _on.Values.Select(p => p.piece).Concat(_off.Select(p => p.piece)))
        {
            if (o == except) continue; var at = o.Place; double k = all <= 0 ? 0 : Math.Clamp(((at.X - from.X) * dx + (at.Y - from.Y) * dy) / all, 0, 1), x = from.X + dx * k - at.X, y = from.Y + dy * k - at.Y; if (x * x + y * y < _apart * _apart * 1.7) most = Math.Max(most, o.Height);
        }
        return Math.Max(.045, most * 1.05);
    }

    /// <summary>How high a hand lifts a piece on its way: over the tallest that stands there, or just off the board.</summary>
    double Over(SceneObject piece, Spot to)
    {
        var from = piece.Place; double dx = to.X - from.X, dy = to.Y - from.Y, all = dx * dx + dy * dy, most = 0; if (all <= 0) return 0;
        foreach (var (_, o) in _on.Values)
        {
            if (o == piece) continue; var at = o.Place; double k = ((at.X - from.X) * dx + (at.Y - from.Y) * dy) / all; if (k is < 0 or > 1) continue;
            double x = from.X + dx * k - at.X, y = from.Y + dy * k - at.Y; if (x * x + y * y < _apart * _apart * .5) most = Math.Max(most, o.Height);
        }
        return most > 0 ? most + .02 : Math.Max(.02, _apart * .4);
    }

    SceneObject New(string name, int place, bool shown)
    {
        var model = _scene[Model(name)]; var o = model.Copy(name + " " + Game.PlaceName(place)); model.Visible = false;
        o.Turn = Turned; o.Place = _where(place); o.Visible = shown; return o;
    }
}
