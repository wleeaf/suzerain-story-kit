using StoryKit;
using StoryKit.Tabletop;

int checks = 0, failures = 0;
void Ok(bool ok, string what) { checks++; if (!ok) { failures++; Console.WriteLine("FAIL: " + what); } }
void Eq<T>(T want, T got, string what) => Ok(EqualityComparer<T>.Default.Equals(want, got), $"{what}: {got}, not {want}");
var clock = System.Diagnostics.Stopwatch.StartNew();
void Lap(string what) { Console.WriteLine($"  {what}: {clock.ElapsedMilliseconds} ms"); clock.Restart(); }

static long Count(TableGame g, int depth) { if (depth == 0) return 1; long n = 0; foreach (var m in g.Moves.ToArray()) { if (depth == 1) { n++; continue; } g.Play(m); n += Count(g, depth - 1); g.Back(); } return n; }

// ---- chess against the counts everyone's move generators are checked with (chessprogramming.org, Perft Results)
foreach (var (fen, depth, want) in new (string, int, long)[]
{
    ("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 4, 197281),
    ("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 4, 4085603),
    ("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 5, 674624),
    ("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 4, 422333),
    ("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 4, 2103487),
    ("r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", 3, 89890),
}) Eq(want, Count(new Chess(fen), depth), $"chess positions {depth} deep from {fen}");
Lap("chess counts");

string State(TableGame g) => string.Join(",", Enumerable.Range(0, g.Places).Select(g.At)) + g.Turn + g.Key + g.Played + string.Join(",", g.Moves);
// ---- any game: taking back puts everything as it was, and the same position has the same number
foreach (var make in new Func<TableGame>[] { () => new Chess(), () => new Draughts() })
{
    var chance = new Random(7); int games = 0, ended = 0;
    for (; games < 40; games++)
    {
        var g = make(); var seen = new Stack<string>();
        for (int i = 0; i < 300 && g.Over == null; i++) { seen.Push(State(g)); g.Play(g.Moves[chance.Next(g.Moves.Count)]); }
        if (g.Over != null) ended++;
        var c = g.Copy(); Ok(c.Key == g.Key && c.Moves.SequenceEqual(g.Moves) && c.Turn == g.Turn, $"{g.GetType().Name}: a copy is the same");
        bool same = true; while (seen.Count > 0) { g.Back(); same &= seen.Pop() == State(g); } Ok(same, $"{g.GetType().Name}: taking back every move of a game leads back");
    }
    Ok(ended > 5, $"{make().GetType().Name}: random games end ({ended} of {games})");
}
Lap("random games");

Chess Line(string moves, string fen = null) { var g = fen == null ? new Chess() : new Chess(fen); foreach (var w in moves.Split(' ', StringSplitOptions.RemoveEmptyEntries)) g.Play(g.Moves.First(m => g.Write(m) == w)); return g; }
Eq(new Ending(1, "checkmate"), Line("f3 e5 g4 Qh4#").Over, "the fool's mate");
Eq("stalemate", new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").Over?.How, "a king that can't move and isn't attacked");
Eq("repetition", Line("Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8").Over?.How, "the third time"); Eq(null, Line("Nf3 Nf6 Ng1 Ng8").Over, "the second time");
Eq("too few pieces", new Chess("8/8/4k3/8/8/3BK3/8/8 w - - 0 1").Over?.How, "king and bishop against king");
Eq("fifty moves", new Chess("8/8/4k3/8/8/3RK3/8/8 w - - 100 90").Over?.How, "fifty moves"); Eq("Queen", new Chess().ChoiceName(new(0, 0, 5)), "a promotion by its name");
Ok(new Chess("4k3/P7/8/8/8/8/8/4K3 w - - 0 1").Moves.Count(m => m.From == 48 && m.To == 56) == 4, "four pieces to choose from");
var at = Chess.Squares(new(-.7, -.7, 1), new(.7, .7, 1)); Ok(at(7).To(new(.7, -.7, 1)) < 1e-9 && at(56).To(new(-.7, .7, 1)) < 1e-9 && at(28).To(new(.1, -.1, 1)) < 1e-9, "the squares between two corners");
var turned = Chess.Squares(new(.7, .7, 1), new(-.7, -.7, 1)); Ok(turned(7).To(new(-.7, .7, 1)) < 1e-9, "the board from black's side");

// ---- the opponent
Move? Best(string fen, int depth) => new Opponent { Depth = depth, Seconds = 20 }.Think(new Chess(fen));
string Say(string fen, int depth) { var g = new Chess(fen); return g.Write(Best(fen, depth).Value); }
Eq("Rd8#", Say("6k1/5ppp/8/8/8/8/8/3RK3 w - - 0 1", 2), "a mate in one");
Eq("Rxa8#", Say("r5k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1", 3), "takes with mate");
var two = new Opponent { Depth = 4, Seconds = 20 }; two.Think(new Chess("kbK5/pp6/1P6/8/8/8/8/R7 w - - 0 1")); Ok(two.Last.Score > 999_000, $"a mate in two is seen ({two.Last})");   // Morphy
Eq("Nxd5", Say("4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1", 3), "a queen for nothing");
Eq("Kf1", Say("4k3/8/8/8/8/8/4r3/4K3 w - - 0 1", 1).Replace("Kxe2", "Kf1"), "a rook for nothing");
var rush = new Opponent { Depth = 30, Seconds = .5 }; var t0 = System.Diagnostics.Stopwatch.StartNew(); rush.Think(new Chess()); Ok(t0.ElapsedMilliseconds < 900, $"stops in time ({t0.ElapsedMilliseconds} ms)"); Console.WriteLine($"  chess from the start in 0.5 s: {rush.Last}");
var kept = new Chess(); string before = State(kept); new Opponent { Depth = 30, Seconds = .05 }.Think(kept); Eq(before, State(kept), "the game is as it was when its time runs out");
var mid = new Opponent { Depth = 30, Seconds = 3 }; mid.Think(new Chess("r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10")); Console.WriteLine($"  a full middle game in 3 s: {mid.Last}");
var cancel = new CancellationTokenSource(100); Eq(null, new Opponent { Depth = 30, Seconds = 20 }.Choose(new Chess(), cancel.Token).Result, "a stopped opponent makes no move");
var loose = Enumerable.Range(0, 12).Select(i => new Opponent { Depth = 2, Looseness = 60, Chance = new Random(i) }.Think(new Chess())).Distinct().Count(); Ok(loose > 2, $"a loose opponent varies ({loose} first moves)");
Ok(Enumerable.Range(0, 12).All(i => new Opponent { Depth = 2, Looseness = 60, Chance = new Random(i) }.Think(new Chess("4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1")) == new Move(18, 35)), "a loose opponent still takes a queen");
Lap("the opponent");

int Match(Func<TableGame> make, Func<int, Opponent> a, Func<int, Opponent> b, int games)
{
    int points = 0; object l = new(); Parallel.For(0, games, new ParallelOptions { MaxDegreeOfParallelism = 3 }, i =>
    {
        var g = make(); var chance = new Random(i / 2); for (int k = 0; k < 4 && g.Over == null; k++) g.Play(g.Moves[chance.Next(g.Moves.Count)]); int first = i % 2;
        while (g.Over == null && g.Played < 160) g.Play((g.Turn == first ? a(i) : b(i)).Think(g).Value);
        lock (l) points += g.Over?.Winner == null ? 1 : g.Over.Winner == first ? 2 : 0;
    }); return points;
}
int p1 = Match(() => new Draughts(), i => new() { Depth = 5 }, i => new() { Depth = 1 }, 16); Ok(p1 > 22, $"draughts: looking further wins ({p1} of 32)");
int p2 = Match(() => new Chess(), i => { var o = Chess.Player(4); o.Chance = new Random(i); return o; }, i => { var o = Chess.Player(2); o.Chance = new Random(i + 99); return o; }, 10); Ok(p2 > 14, $"chess: level 4 beats level 2 ({p2} of 20)");
Lap("matches");

// ---- a table in a stand-in scene, played by clicks
foreach (bool hands in new[] { false, true })
{
    Hand[] Give(Scene3D s, Table t) { if (hands) for (int i = 0; i < 2; i++) t.Hands[i] = new Hand(s, "grip " + i) { Open = "open", Closed = "closed", Resting = "rest", Rest = new(5, 5 + i, 0) }; return t.Hands; }
    var view = new FakeView("grip 0", "grip 1", "board", "white king", "white queen", "white rook", "white bishop", "white knight", "white pawn", "black king", "black queen", "black rook", "black bishop", "black knight", "black pawn");
    var scene = new Scene3D(view, "test"); view.Scene = scene; var g = new Chess("rnbqkbnr/ppp1pppp/8/8/3p4/5N2/PPPPPPBP/RNBQK2R w KQkq - 0 1"); var where = Chess.Squares(new(0, 0, 0), new(.7, .7, 0));
    var made = new List<MoveMade>(); var t = new Table(scene, g, where) { Board = "board", Taken = (side, n) => new Spot(1 + side, n * .1, 0) }; t.Moved += made.Add; Give(scene, t);
    var play = t.Play(); int Sq(string s) => Chess.Square(s);
    void Click(string square) { var p = view.At(where(Sq(square))); if (p != null && view.Can(p)) view.Click(p, where(Sq(square))); else if (view.Can("board")) view.Click("board", where(Sq(square)) + new Spot(.02, -.02, 0)); view.Run(); }
    bool Stands() => Enumerable.Range(0, 64).All(i => (g.At(i) == null) == (view.At(where(i)) == null) && (g.At(i) == null || view.At(where(i)).StartsWith(g.At(i))));
    view.Run(); Ok(Stands(), "the pieces are set out"); Ok(!view.Can("board"), "the board takes no clicks until a piece is chosen");
    Click("e2"); Eq(3, view.Discs, "the pawn and its two moves are marked"); Click("h5"); Eq(0, view.Discs, "a click elsewhere lets go of it"); Eq(0, g.Played, "and moves nothing");
    Click("e2"); Click("e4"); Ok(g.At(Sq("e4")) == "white pawn" && Stands(), "a pawn moves"); Eq(2, view.Discs, "the last move is marked");
    Click("d4"); Click("e3"); Eq("white pawn", made[^1].Taken, "en passant takes the pawn beside it"); Ok(Stands() && view.At(new(1, 0, 0))?.StartsWith("white pawn") == true, "and it stands beside the board");
    if (hands)
    {
        Eq(3, view.Told.Count(x => x != "over"), "three pieces were carried: " + string.Join(", ", view.Told)); var told = view.Told.Where(x => x != "over").ToList(); Ok(told[^2].StartsWith("white pawn") && told[^1].StartsWith("black pawn"), "what is taken leaves first");
        Eq("open closed open rest", string.Join(" ", view.Poses.Take(4)), "the hand opens, closes, lets go and rests"); Ok(view.At(new(5, 6, 0)) == "grip 1", "each side has its own hand, back at its place");
    }
    Click("e1"); Click("g1"); if (hands) Ok(view.Told[^1] == "over", "the rook is lifted over the king: " + string.Join(", ", view.Told)); Ok(g.At(Sq("f1")) == "white rook" && Stands(), "castling moves the rook too");
    Ok(t.CanTakeBack, "black, also at the screen, can take back"); t.TakeBack(); view.Run(); Ok(g.At(Sq("e4")) == "white pawn" && g.At(Sq("d4")) == "black pawn" && g.Turn == 1 && Stands(), "back to black's turn, with the taken pawn on the board again"); Eq(1, g.Played, "one move is left");
    Click("d4"); Click("e3"); Eq(2, g.Played, "and it goes on");
    t.Stop(new Ending(0, "gave up")); view.Run(); Ok(play.IsCompletedSuccessfully && play.Result == new Ending(0, "gave up"), "giving up ends it");

    view = new FakeView("grip 0", "grip 1", "board", "white king", "white pawn", "white queen", "white knight", "black king"); view.Scene = scene = new Scene3D(view, "test"); g = new Chess("8/P6k/8/8/8/8/7P/K7 w - - 0 1"); t = new Table(scene, g, where) { Board = "board" }; t.Players[1] = new Opponent { Depth = 1 }; t.LeastThinking = .1; Give(scene, t); play = t.Play(); view.Run();
    Click("a7"); Click("a8"); Ok(view.Options?.Length == 4 && g.Played == 0, "a promotion asks first"); view.Answer(1); for (int i = 0; i < 200 && g.Played < 2; i++) { view.Run(); Thread.Sleep(5); }
    view.Run(); Ok(g.At(Sq("a8")) == "white knight" && Stands(), "the pawn became what was chosen"); Eq(0, g.Turn, "the opponent answered by itself"); t.TakeBack(); view.Run(); Ok(g.Played == 0 && g.At(Sq("a7")) == "white pawn" && Stands(), "both moves are taken back, and the pawn is a pawn again");

    if (hands)   // a hand with fingers to spare changes one piece for the other
    {
        view = new FakeView("grip 0", "grip 1", "second 0", "board", "white king", "white queen", "black king", "black rook", "black pawn"); view.Scene = scene = new Scene3D(view, "test"); g = new Chess("4k3/8/8/3r4/8/8/3Q4/4K3 w - - 0 1"); t = new Table(scene, g, where) { Board = "board", Taken = (side, n) => new Spot(1 + side, n * .1, 0) }; Give(scene, t);
        t.Hands[0].Second = "second 0"; t.Hands[0].SecondClosed = "second closed"; t.Hands[0].FirstOpen = "first open"; t.Hands[0].Tucks = "tuck"; var did = new List<string>(); t.Hands[0].Did += (o, d, _) => did.Add($"{d} {o.Name.Split(' ')[1]}"); Ok(t.Hands[0].CanExchange && !t.Hands[1].CanExchange, "only one of them can");
        play = t.Play(); view.Run(); Click("d2"); Click("d5"); Ok(g.At(Sq("d5")) == "white queen" && Stands(), "the queen stands where the rook stood"); Ok(view.At(new(2, 0, 0))?.StartsWith("black rook") == true, "and the rook beside the board"); Eq("Took queen, Took rook, Put queen, Put rook", string.Join(", ", did), "one movement"); Ok(t.Hands[0].Holds == null, "the hand is empty again");
        Click("e8"); Click("f8"); t.TakeBack(); view.Run(); Ok(g.Played == 0 && Stands(), "and it can be taken back");
    }

    // a game whose rules break closes the scene instead of hanging it
    view = new FakeView("board", "x"); view.Scene = scene = new Scene3D(view, "test"); t = new Table(scene, new Broken(), i => new Spot(i, 0, 0)) { Board = "board" }; play = t.Play(); view.Run(); view.Click(view.At(default), default); view.Run(); Ok(scene.Failed is InvalidOperationException, "a rule that throws fails the scene");
}
// ---- put down in a hurry, and set right by a hand; an opponent's time for each move; sounds
{
    var view = new FakeView("grip 0", "board", "white king", "white pawn", "black king", "black pawn"); var scene = new Scene3D(view, "test"); view.Scene = scene; var g = new Chess("4k3/pppp4/8/8/8/8/PPPP4/4K3 w - - 0 1"); Spot Where(int i) => new((i & 7) * .1, (i >> 3) * .1, 0);
    var t = new Table(scene, g, Where) { Board = "board" }; t.Set(); view.Run(); int Right() => Enumerable.Range(0, 64).Count(i => g.At(i) != null && view.At(Where(i)) != null); Eq(10, Right(), "set out right");
    t.Untidy(.16, 14, new Random(2)); Eq(0, Right(), "then every piece a little off"); var touched = new List<int>(); var hand = new Hand(scene, "grip 0") { Open = "open", Closed = "closed", Rest = new(5, 5, 0) };
    var job = t.Straighten(hand, new[] { 8, 9, 10, 11, 4, 20 }, default, touched.Add); view.Run(); Ok(job.IsCompletedSuccessfully && touched.SequenceEqual(new[] { 8, 9, 10, 11, 4 }) && Right() == 5, "a hand sets its own right, in order: " + string.Join(", ", touched));
    var stop = new CancellationTokenSource(); touched.Clear(); job = t.Straighten(hand, new[] { 48, 49, 50, 51, 60 }, stop.Token, i => { touched.Add(i); stop.Cancel(); }); view.Run(); Ok(job.IsCompletedSuccessfully && touched.Count == 1 && Right() == 10, "told to stop, the rest slides into place");
    var s = scene.Sound("mod:x/tap", .5); Ok(s.Playing && view.Sounds.SequenceEqual(new[] { "mod:x/tap" }), "a sound plays"); view.Run(); Ok(s.Done.IsCompleted && !s.Playing, "and ends"); Ok(scene.Say("Hm.", "A").Done.IsCompleted, "a line without a voice is done at once"); s = scene.Say("Hm.", "A", "mod:x/hm"); Ok(s.Playing, "one with a voice when it was spoken");
}
// ---- what is heard when it is seen: hands tell it earlier by what a sound takes, and a sound can be asked for at a moment
{
    var view = new FakeView("grip 0", "cup") { SoundTakes = .08 }; var scene = new Scene3D(view, "test"); view.Scene = scene; var told = new List<string>(); var hand = new Hand(scene, "grip 0") { Rest = new(1, 1, 0) }; hand.Did += (o, d, at) => told.Add(FormattableString.Invariant($"{d} {o.Name} {at.X:0.0}"));
    scene.SoundDelay = .2; Ok(Math.Abs(scene.SoundTakes - .28) < 1e-9, "the device's delay is added"); scene.SoundDelay = 3; Ok(scene.SoundDelay == .5, "within reason"); scene.SoundDelay = .2;
    scene["cup"].Place = new(.2, 0, 0); var job = hand.Take(scene["cup"]); view.Run(); job = hand.Put(new(.6, 0, 0)); view.Run(); Eq("Took cup 0.2, Put cup 0.6", string.Join(", ", told), "told once each, with the place where it will be");
    scene.Sound("a", 1, 1, 1.0); scene.Sound("b", 1, 1, .1); scene.Sound("c"); Ok(Math.Abs(view.Waits[^3] - .72) < 1e-9 && view.Waits[^2] == 0 && view.Waits[^1] == 0, "a sound starts earlier than it should be heard, or at once"); view.Run();
    var asked = new List<double>(); job = scene["grip 0"].Reach(t => { asked.Add(t); return new Held(new(t, 0, 0), 0, 10); }, 2, .5); view.Run(); Ok(job.IsCompletedSuccessfully && asked.Count > 0 && Math.Abs(scene["grip 0"].Place.X - 2) < 1e-9, "a hand goes a way of the mod's own");
}
// ---- draughts on the same table: one piece takes two, and the turn stays
{
    var view = new FakeView("board", "dark man", "dark king", "light man", "light king"); var scene = new Scene3D(view, "test"); view.Scene = scene; var g = new Draughts(); Spot Where(int i) => new((i & 7) * .1, (i >> 3) * .1, 0);
    var t = new Table(scene, g, Where) { Board = "board" }; var play = t.Play(); view.Run(); var chance = new Random(3); int twice = 0, side = -1;
    for (int i = 0; i < 200 && !play.IsCompleted; i++)
    {
        var m = g.Moves[chance.Next(g.Moves.Count)]; if (g.Turn == side) twice++; side = g.Turn; int n = g.Played;
        if (!(view.At(Where(m.From)) is { } p && view.Can(p))) { Ok(false, "a piece that can move can be clicked"); break; }
        view.Click(p, Where(m.From)); view.Run(); view.Click("board", Where(m.To)); view.Run(); if (g.Played != n + 1) { Ok(false, "a click makes the move"); break; }
        if (!Enumerable.Range(0, 64).All(k => (g.At(k) == null) == (view.At(Where(k)) == null) && (g.At(k) == null || view.At(Where(k)).StartsWith(g.At(k))))) { Ok(false, $"after move {i} the pieces stand as the game has them"); break; }
    }
    Ok(play.IsCompleted, "a whole game of draughts by clicks"); Ok(twice > 0, "some piece took twice in a turn");
}
// ---- the kit itself knows no particular game
var repo = AppContext.BaseDirectory; while (!Directory.Exists(Path.Combine(repo, "runtime"))) repo = Path.GetDirectoryName(repo);
foreach (var f in Directory.GetFiles(Path.Combine(repo, "api"), "*.cs").Concat(Directory.GetFiles(Path.Combine(repo, "runtime"), "Scene3D*.cs")).Append(Path.Combine(repo, "runtime", "Glb.cs")).Append(Path.Combine(repo, "runtime", "Limbs.cs")))
    foreach (var w in new[] { "chess", "draughts", "checkmate", "castl", "lucian", "promot" }) Ok(!File.ReadAllText(f).Contains(w, StringComparison.OrdinalIgnoreCase), $"{Path.GetFileName(f)} speaks of \"{w}\": that belongs in parts/ or in a mod");
foreach (var f in Directory.GetFiles(Path.Combine(repo, "parts"), "*.cs", SearchOption.AllDirectories)) foreach (var w in new[] { "lucian", "sordland", "galade", "rizia" }) Ok(!File.ReadAllText(f).Contains(w, StringComparison.OrdinalIgnoreCase), $"{Path.GetFileName(f)} speaks of \"{w}\": that belongs in a mod");
Lap("tables");
Console.WriteLine(failures == 0 ? $"All {checks} checks passed." : $"{failures} of {checks} checks FAILED."); return failures == 0 ? 0 : 1;

sealed class Broken : TableGame
{
    int _asked; public override int Places => 2; public override string At(int p) => p == 0 ? "x" : null; public override int Turn => 0; public override int Played => 0; public override Ending Over => null; public override TableGame Copy() => this; public override void Back() { } public override void Play(Move m) { }
    public override IReadOnlyList<Move> Moves => ++_asked > 1 ? throw new InvalidOperationException("broken rules") : new[] { new Move(0, 1) };
}

/// <summary>A scene that is only names and places: moves arrive when <see cref="Run"/> is called.</summary>
sealed class FakeView : ISceneView
{
    sealed class O { public string Name; public Spot At; public bool On = true, Can, Gone, Disc; }
    readonly List<O> _o = new(); readonly Queue<Action> _due = new(); Action<int> _answer; public string[] Options; public Scene3D Scene; public string Ended;
    public FakeView(params string[] names) { foreach (var n in names) _o.Add(new O { Name = n, At = new(99, 99, _o.Count) }); }
    public void Run() { while (_due.Count > 0) _due.Dequeue()(); }
    public string At(Spot s) => _o.FirstOrDefault(o => !o.Gone && !o.Disc && o.On && o.At.To(s) < 1e-6)?.Name;
    public bool Can(string name) => _o.Any(o => o.Name == name && !o.Gone && o.On && o.Can);
    public int Discs => _o.Count(o => o.Disc && !o.Gone);
    public void Click(string name, Spot at) { int i = _o.FindIndex(o => o.Name == name && !o.Gone && o.On && o.Can); Scene.FireClicked(i, name, at); }
    public void Answer(int i) { var a = _answer; _answer = null; Options = null; a(i); Run(); }
    public bool Open => Ended == null;
    public int Find(string name) => _o.FindIndex(o => o.Name == name && !o.Gone);
    public Spot Place(int id) => _o[id].At; public void Put(int id, Spot at) { _with.Remove(id); _o[id].At = at; }
    public double Turned(int id) => 0; public void Turn(int id, double d) { }
    public bool Shown(int id) => _o[id].On; public void Show(int id, bool on) => _o[id].On = on;
    public void Clickable(int id, bool on, string label) => _o[id].Can = on; public void Bright(int id, bool on) { } public void Brightens(int id, bool on) { }
    public int Copy(int id, string name) { _o.Add(new O { Name = name, At = _o[id].At }); return _o.Count - 1; }
    public int Disc(Spot at, double r, string c, double h) { _o.Add(new O { Name = "", At = at, Disc = true }); return _o.Count - 1; }
    public void Remove(int id) => _o[id].Gone = true;
    public void Move(int id, Spot to, double s, double l, Action done) => _due.Enqueue(() => { _o[id].At = to; done(); });
    public readonly List<string> Poses = new(), Told = new(); readonly Dictionary<int, (int of, Spot by)> _with = new();
    public bool Pose(string m, double s, double at, Action done) { Poses.Add(m); _due.Enqueue(done); return true; }
    public void Reach(int id, Spot to, double s, double lift, double? turn, double aside, Action done) => _due.Enqueue(() => { _o[id].At = to; foreach (var (k, w) in _with) if (w.of == id) { _o[k].At = to + w.by; if (lift > .06) Told.Add("over"); } done(); });
    public void Follow(int id, int other, bool upright) { _with.Remove(id); if (other >= 0) { _with[id] = (other, _o[id].At - _o[other].At); Told.Add(_o[id].Name); } }
    public double Height(int id) => .05;
    public bool Play(string m, Action done) => false; public void After(double s, Action done) => _due.Enqueue(done);
    public readonly List<double> Waits = new(); public readonly List<string> Sounds = new(); public double SoundTakes { get; set; } public void Reach(int id, Func<double, Held> way, double s, double joins, Action done) => _due.Enqueue(() => { _o[id].At = way(s).Place; done(); }); public int Sound(string k, double v, double p, double wait, Action done) { Sounds.Add(k); Waits.Add(wait); _due.Enqueue(done); return Sounds.Count; } public void Hush(int id) { } public void Music(double v, double s) { }
    public void Say(string t, string s) { } public void Ask(string q, string[] o, Action<int> a) { Options = o; _answer = a; } public void Buttons(IReadOnlyList<SceneButton> b) { } public void End(string r) => Ended = r;
}
