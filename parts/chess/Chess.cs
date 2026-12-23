// Chess for a Story Kit table: copy this file into your mod's code/ folder.
//   var table = new Table(scene, new Chess(), Chess.Squares(scene["a1"].Place, scene["h8"].Place)) { Board = "board" };
//   table.Players[1] = Chess.Player(3);
// The 3D file needs an object for each piece: "white king", "white queen", "white rook", "white bishop", "white knight",
// "white pawn", and the same in black (or say what they are called with table.Model).
using System;
using System.Collections.Generic;
using System.Linq;
using StoryKit;
using StoryKit.Tabletop;

/// <summary>The rules of chess: every legal move, castling, en passant, promotion, mate, stalemate, and the draws by
/// repetition, by fifty moves and by too few pieces. Squares are numbered a1 = 0, b1 = 1 … h8 = 63.</summary>
public sealed class Chess : TableGame
{
    const int P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;   // black's are the same, negative
    static readonly string[] Kinds = { "", "pawn", "knight", "bishop", "rook", "queen", "king" };
    static readonly string[] White = Kinds.Select(k => "white " + k).ToArray(), Black = Kinds.Select(k => "black " + k).ToArray();
    static readonly int[] Worth = { 0, 100, 320, 330, 500, 900, 0 };

    struct Was { public Move Move; public sbyte Piece, Taken; public sbyte Castle, Pass; public int Quiet; public ulong Key; public List<Move> Moves; public bool Check; }

    readonly sbyte[] _at = new sbyte[64]; readonly int[] _king = new int[2]; readonly List<Was> _was = new(); readonly List<ulong> _keys = new();
    int _side, _castle, _pass = -1, _quiet, _played; ulong _key; List<Move> _moves; bool? _check; bool _ahead; readonly bool _blackBegan;

    /// <summary>A new game, or one from a position in FEN.</summary>
    public Chess(string fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")
    {
        var f = fen.Split(' ', StringSplitOptions.RemoveEmptyEntries); int r = 7, c = 0;
        foreach (char x in f[0])
            if (x == '/') { r--; c = 0; } else if (char.IsDigit(x)) c += x - '0';
            else { int k = " pnbrqk".IndexOf(char.ToLowerInvariant(x)); if (k < 1 || r < 0 || c > 7) throw new ArgumentException($"\"{fen}\" is not a chess position."); _at[r * 8 + c++] = (sbyte)(char.IsUpper(x) ? k : -k); }
        _side = f.Length > 1 && f[1] == "b" ? 1 : 0; _blackBegan = _side == 1;
        if (f.Length > 2) foreach (char x in f[2]) _castle |= x switch { 'K' => 1, 'Q' => 2, 'k' => 4, 'q' => 8, _ => 0 };
        if (f.Length > 3 && f[3] != "-") _pass = Square(f[3]);
        if (f.Length > 4 && int.TryParse(f[4], out var q)) _quiet = q;
        for (int i = 0; i < 64; i++) if (_at[i] == K) _king[0] = i; else if (_at[i] == -K) _king[1] = i;
        for (int i = 0; i < 64; i++) if (_at[i] != 0) _key ^= Mark(_at[i], i);
        _key ^= CastleMarks[_castle] ^ (_pass >= 0 ? PassMarks[_pass & 7] : 0) ^ (_side == 1 ? BlackMark : 0); _keys.Add(_key);
    }
    Chess(Chess o) { Array.Copy(o._at, _at, 64); _king[0] = o._king[0]; _king[1] = o._king[1]; (_side, _castle, _pass, _quiet, _played, _key, _blackBegan) = (o._side, o._castle, o._pass, o._quiet, o._played, o._key, o._blackBegan); _keys.AddRange(o._keys); _ahead = true; }

    // ---- what a table asks
    public override int Places => 64;
    public override string PlaceName(int i) => $"{(char)('a' + (i & 7))}{(i >> 3) + 1}";
    /// <summary>The number of a square by its name.</summary>
    public static int Square(string name) => name.Length == 2 && name[0] is >= 'a' and <= 'h' && name[1] is >= '1' and <= '8' ? (name[1] - '1') * 8 + name[0] - 'a' : throw new ArgumentException($"\"{name}\" is not a square.");
    public override string At(int i) => _at[i] == 0 ? null : _at[i] > 0 ? White[_at[i]] : Black[-_at[i]];
    public override int Turn => _side;
    public override int Played => _played;
    public override TableGame Copy() => new Chess(this);
    public override string ChoiceName(Move m) => m.Choice is > 0 and < 7 ? char.ToUpperInvariant(Kinds[m.Choice][0]) + Kinds[m.Choice][1..] : "";
    /// <summary>Whether the side to move is in check.</summary>
    public bool InCheck => _check ??= Attacked(_king[_side], 1 - _side);

    public override Ending Over
    {
        get
        {
            if (_quiet >= 100 && Moves.Count > 0) return new(null, "fifty moves");
            // Thinking ahead, once is enough: what came again can come a third time.
            int again = 0; for (int i = _keys.Count - 3; i >= 0 && i >= _keys.Count - 1 - _quiet; i -= 2) if (_keys[i] == _key) again++;
            if (again >= (_ahead ? 1 : 2)) return new(null, "repetition");
            if (TooFew()) return new(null, "too few pieces");
            if (Moves.Count > 0) return null;
            return InCheck ? new(1 - _side, "checkmate") : new(null, "stalemate");
        }
    }
    bool TooFew()
    {
        int light = 0; for (int i = 0; i < 64; i++) { int k = Math.Abs(_at[i]); if (k is P or R or Q) return false; if (k is N or B && ++light > 1) return false; }
        return true;
    }

    /// <summary>Where the squares are in the scene, from the middles of two opposite corners (a1 and h8), white's side
    /// nearest. For the player to sit behind black, give them the other way round, and turn the pieces.</summary>
    public static Func<int, Spot> Squares(Spot a1, Spot h8)
    {
        // On a board that lies straight or turned: along the files is half the diagonal, turned.
        double dx = h8.X - a1.X, dy = h8.Y - a1.Y; double fx = (dx + dy) / 14, fy = (dy - dx) / 14, rx = (dx - dy) / 14, ry = (dx + dy) / 14;
        return i => new Spot(a1.X + fx * (i & 7) + rx * (i >> 3), a1.Y + fy * (i & 7) + ry * (i >> 3), a1.Z + (h8.Z - a1.Z) * ((i & 7) + (i >> 3)) / 14);
    }

    /// <summary>A computer player, from 1 (a beginner, who overlooks a lot) over 3 (a fair club evening) to 6 (as well as it
    /// can in a few seconds).</summary>
    public static Opponent Player(int level) => Math.Clamp(level, 1, 6) switch
    {
        1 => new() { Depth = 1, Looseness = 320, Seconds = 1 }, 2 => new() { Depth = 1, Looseness = 120, Seconds = 1 },
        3 => new() { Depth = 2, Looseness = 70, Seconds = 1 }, 4 => new() { Depth = 3, Looseness = 40, Seconds = 1.5 },
        5 => new() { Depth = 5, Looseness = 12, Seconds = 3 }, _ => new() { Depth = 20, Looseness = 0, Seconds = 5 },
    };

    // ---- the moves
    static readonly int[][] Steps = { null, null, new[] { 17, 15, 10, 6, -17, -15, -10, -6 }, new[] { 9, 7, -9, -7 }, new[] { 8, -8, 1, -1 }, new[] { 9, 7, -9, -7, 8, -8, 1, -1 }, new[] { 9, 7, -9, -7, 8, -8, 1, -1 } };
    static readonly int[][][] Reach = Enumerable.Range(0, 7).Select(k => Steps[k] == null ? null : Enumerable.Range(0, 64).Select(i => Steps[k].Where(d => Near(i, i + d)).ToArray()).ToArray()).ToArray();
    static bool Near(int a, int b) => b is >= 0 and < 64 && Math.Abs((a & 7) - (b & 7)) <= 2;

    public override IReadOnlyList<Move> Moves => _moves ??= Legal();

    List<Move> Legal()
    {
        var all = new List<Move>(48); int s = _side == 0 ? 1 : -1;
        for (int i = 0; i < 64; i++)
        {
            int p = _at[i] * s; if (p <= 0) continue;
            if (p == P)
            {
                int up = 8 * s, to = i + up; if (to is < 0 or > 63) continue;
                if (_at[to] == 0) { Pawn(all, i, to); if ((i >> 3) == (_side == 0 ? 1 : 6) && _at[to + up] == 0) all.Add(new(i, to + up)); }
                if ((i & 7) > 0 && (_at[to - 1] * s < 0 || to - 1 == _pass)) Pawn(all, i, to - 1);
                if ((i & 7) < 7 && (_at[to + 1] * s < 0 || to + 1 == _pass)) Pawn(all, i, to + 1);
                continue;
            }
            foreach (int d in Reach[p][i])
                for (int from = i, to = i + d; Near(from, to); from = to, to += d) { int on = _at[to] * s; if (on <= 0) all.Add(new(i, to)); if (on != 0 || p is N or K) break; }
        }
        int home = _side == 0 ? 4 : 60;
        if (_king[_side] == home && (_castle >> (_side * 2) & 3) != 0 && !InCheck)
        {
            if ((_castle >> (_side * 2) & 1) != 0 && _at[home + 1] == 0 && _at[home + 2] == 0 && !Attacked(home + 1, 1 - _side)) all.Add(new(home, home + 2));
            if ((_castle >> (_side * 2) & 2) != 0 && _at[home - 1] == 0 && _at[home - 2] == 0 && _at[home - 3] == 0 && !Attacked(home - 1, 1 - _side)) all.Add(new(home, home - 2));
        }
        int n = 0; for (int i = 0; i < all.Count; i++) if (Safe(all[i])) all[n++] = all[i];
        all.RemoveRange(n, all.Count - n); return all;
    }
    static void Pawn(List<Move> all, int from, int to) { if ((to >> 3) is 0 or 7) { all.Add(new(from, to, Q)); all.Add(new(from, to, N)); all.Add(new(from, to, R)); all.Add(new(from, to, B)); } else all.Add(new(from, to)); }

    /// <summary>Whether a move leaves its own king out of check.</summary>
    bool Safe(Move m)
    {
        sbyte p = _at[m.From], t = _at[m.To]; int k = Math.Abs(p), ep = k == P && m.To == _pass ? (_side == 0 ? m.To - 8 : m.To + 8) : -1; sbyte e = 0;
        _at[m.From] = 0; _at[m.To] = p; if (ep >= 0) { e = _at[ep]; _at[ep] = 0; }
        bool ok = !Attacked(k == K ? m.To : _king[_side], 1 - _side);
        _at[m.From] = p; _at[m.To] = t; if (ep >= 0) _at[ep] = e; return ok;
    }

    bool Attacked(int i, int by)
    {
        int s = by == 0 ? 1 : -1, c = i & 7, r = i >> 3, pr = by == 0 ? r - 1 : r + 1;
        if (pr is >= 0 and < 8) { if (c > 0 && _at[pr * 8 + c - 1] == P * s) return true; if (c < 7 && _at[pr * 8 + c + 1] == P * s) return true; }
        foreach (int d in Reach[N][i]) if (_at[i + d] == N * s) return true;
        foreach (int d in Reach[K][i])
        {
            bool slant = d is 9 or 7 or -9 or -7; int far = 0;
            for (int from = i, to = i + d; Near1(from, to); from = to, to += d) { int p = _at[to] * s; far++; if (p == 0) continue; if (p == Q || p == (slant ? B : R) || p == K && far == 1) return true; break; }
        }
        return false;
    }
    static bool Near1(int a, int b) => b is >= 0 and < 64 && Math.Abs((a & 7) - (b & 7)) <= 1;

    static readonly int[] Rights = Enumerable.Range(0, 64).Select(i => i switch { 0 => ~2, 7 => ~1, 4 => ~3, 56 => ~8, 63 => ~4, 60 => ~12, _ => ~0 }).ToArray();

    public override void Play(Move m)
    {
        sbyte p = _at[m.From]; int k = Math.Abs(p); int ep = k == P && m.To == _pass ? (_side == 0 ? m.To - 8 : m.To + 8) : -1; sbyte t = ep >= 0 ? _at[ep] : _at[m.To];
        _was.Add(new Was { Move = m, Piece = p, Taken = t, Castle = (sbyte)_castle, Pass = (sbyte)_pass, Quiet = _quiet, Key = _key, Moves = _moves, Check = InCheck });
        ulong key = _key ^ CastleMarks[_castle] ^ (_pass >= 0 ? PassMarks[_pass & 7] : 0) ^ BlackMark;
        if (t != 0) key ^= Mark(t, ep >= 0 ? ep : m.To); if (ep >= 0) _at[ep] = 0;
        sbyte put = m.Choice != 0 ? (sbyte)(_side == 0 ? m.Choice : -m.Choice) : p; _at[m.From] = 0; _at[m.To] = put; key ^= Mark(p, m.From) ^ Mark(put, m.To);
        if (k == K) { _king[_side] = m.To; if (Math.Abs(m.To - m.From) == 2) { var (a, b) = Rook(m); sbyte rook = _at[a]; _at[a] = 0; _at[b] = rook; key ^= Mark(rook, a) ^ Mark(rook, b); } }
        _castle &= Rights[m.From] & Rights[m.To]; _quiet = k == P || t != 0 ? 0 : _quiet + 1;
        _pass = -1;
        if (k == P && Math.Abs(m.To - m.From) == 16)
        {
            int c = m.To & 7; sbyte foe = (sbyte)-p;   // only where a pawn stands ready to take it, so the same position has the same key
            if (c > 0 && _at[m.To - 1] == foe || c < 7 && _at[m.To + 1] == foe) _pass = (m.From + m.To) / 2;
        }
        _side ^= 1; _key = key ^ CastleMarks[_castle] ^ (_pass >= 0 ? PassMarks[_pass & 7] : 0); _keys.Add(_key); _moves = null; _check = null; _played++;
    }
    static (int from, int to) Rook(Move king) => king.To > king.From ? (king.To + 1, king.To - 1) : (king.To - 2, king.To + 1);

    public override void Back()
    {
        var w = _was[^1]; _was.RemoveAt(_was.Count - 1); _keys.RemoveAt(_keys.Count - 1); var m = w.Move; _side ^= 1; _played--;
        _at[m.From] = w.Piece; _at[m.To] = w.Taken; int k = Math.Abs(w.Piece);
        if (k == P && m.To == w.Pass) { _at[m.To] = 0; _at[_side == 0 ? m.To - 8 : m.To + 8] = w.Taken; }
        if (k == K) { _king[_side] = m.From; if (Math.Abs(m.To - m.From) == 2) { var (a, b) = Rook(m); _at[a] = _at[b]; _at[b] = 0; } }
        (_castle, _pass, _quiet, _key, _moves, _check) = (w.Castle, w.Pass, w.Quiet, w.Key, w.Moves, w.Check);
    }

    // ---- what a computer player asks
    static readonly ulong[] Marks = Numbers(13 * 64, 1), CastleMarks = Numbers(16, 2), PassMarks = Numbers(8, 3); static readonly ulong BlackMark = Numbers(1, 4)[0];
    static ulong[] Numbers(int n, ulong seed) { var r = new ulong[n]; ulong x = seed * 0x9E3779B97F4A7C15; for (int i = 0; i < n; i++) { x += 0x9E3779B97F4A7C15; ulong z = x; z = (z ^ z >> 30) * 0xBF58476D1CE4E5B9; z = (z ^ z >> 27) * 0x94D049BB133111EB; r[i] = z ^ z >> 31; } return r; }
    static ulong Mark(int piece, int at) => Marks[(piece + 6) * 64 + at];
    public override ulong Key => _key;

    public override bool Forcing(Move m) => InCheck || _at[m.To] != 0 || m.Choice != 0 || m.To == _pass && Math.Abs(_at[m.From]) == P;
    public override int Promise(Move m)
    {
        int t = Math.Abs(_at[m.To]), p = Math.Abs(_at[m.From]), v = 0;
        if (t != 0) v += 10000 + Worth[t] * 10 - Worth[p]; if (m.Choice != 0) v += 5000 + Worth[m.Choice]; return v;
    }

    // Where each piece likes to stand (Tomasz Michniewski's simplified evaluation, free to use), a8 first as it is read.
    static readonly int[][] Likes =
    {
        null,
        new[] { 0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0 },
        new[] { -50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50 },
        new[] { -20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20 },
        new[] { 0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0 },
        new[] { -20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20 },
        new[] { -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20 },
        new[] { -50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50 },   // the king, when few pieces are left
    };

    public override int Score()
    {
        int v = 0, heavy = 0, count = 0; Span<int> pawns = stackalloc int[16]; Span<int> front = stackalloc int[16]; Span<int> bishops = stackalloc int[2]; front.Fill(-1);
        for (int i = 0; i < 64; i++)
        {
            int p = _at[i]; if (p == 0) continue; count++; int s = p > 0 ? 0 : 1, k = Math.Abs(p); if (k is not (P or K)) heavy += Worth[k]; if (k == B) bishops[s]++;
            if (k == P) { int f = s * 8 + (i & 7), up = s == 0 ? i >> 3 : 7 - (i >> 3); pawns[f]++; if (up > front[f]) front[f] = up; }
        }
        double late = 1 - Math.Clamp((heavy - 1300) / 4000.0, 0, 1);
        for (int i = 0; i < 64; i++)
        {
            int p = _at[i]; if (p == 0) continue; int s = p > 0 ? 0 : 1, k = Math.Abs(p), f = i & 7, up = s == 0 ? i >> 3 : 7 - (i >> 3), look = (7 - up) * 8 + f, x = Worth[k];
            x += k == K ? (int)(Likes[K][look] * (1 - late) + Likes[7][look] * late) : Likes[k][look];
            if (k == P)
            {
                if (pawns[s * 8 + f] > 1) x -= 10; if ((f == 0 || pawns[s * 8 + f - 1] == 0) && (f == 7 || pawns[s * 8 + f + 1] == 0)) x -= 12;
                bool free = true; for (int g = Math.Max(0, f - 1); g <= Math.Min(7, f + 1) && free; g++) for (int r = up + 1; r < 7 && free; r++) if (_at[(s == 0 ? r : 7 - r) * 8 + g] == (s == 0 ? -P : P)) free = false;
                if (free) x += (int)((up * up * 3) * (.5 + late));
            }
            else if (k == R) { if (pawns[s * 8 + f] == 0) x += pawns[(1 - s) * 8 + f] == 0 ? 20 : 10; }
            else if (k == K && late < .6) { for (int g = Math.Max(0, f - 1); g <= Math.Min(7, f + 1); g++) if (pawns[s * 8 + g] == 0) x -= 15; }
            if (k is B or N or Q or R) { int go = 0; foreach (int d in Reach[k][i]) for (int a = i, b = i + d; Near(a, b); a = b, b += d) { go++; if (_at[b] != 0 || k == N) break; } x += go * (k == Q ? 1 : k == R ? 2 : 3); }
            v += s == 0 ? x : -x;
        }
        v += (bishops[0] > 1 ? 30 : 0) - (bishops[1] > 1 ? 30 : 0);
        // With a won ending, the other king belongs in a corner, with this one near.
        if (count < 8 && Math.Abs(v) > 350) { int w = v > 0 ? 0 : 1, a = _king[w], b = _king[1 - w]; int mid = Math.Max(3 - (b & 7), (b & 7) - 4) + Math.Max(3 - (b >> 3), (b >> 3) - 4), apart = Math.Abs((a & 7) - (b & 7)) + Math.Abs((a >> 3) - (b >> 3)); v += (w == 0 ? 1 : -1) * (mid * 12 + (14 - apart) * 5); }
        return (_side == 0 ? v : -v) + 8;
    }

    /// <summary>A move as players write it (Nf3, exd5, O-O, e8=Q+), before it is made.</summary>
    public string Write(Move m)
    {
        int k = Math.Abs(_at[m.From]); string s; bool takes = Forcing(m) && (_at[m.To] != 0 || k == P && m.To == _pass);
        if (k == K && Math.Abs(m.To - m.From) == 2) s = m.To > m.From ? "O-O" : "O-O-O";
        else if (k == P) s = (takes ? PlaceName(m.From)[..1] + "x" : "") + PlaceName(m.To) + (m.Choice != 0 ? "=" + " PNBRQK"[m.Choice] : "");
        else
        {
            var twins = Moves.Where(o => o.To == m.To && o.From != m.From && _at[o.From] == _at[m.From]).Select(o => o.From).ToList(); var from = PlaceName(m.From);
            s = " PNBRQK"[k] + (twins.Count == 0 ? "" : twins.All(t => (t & 7) != (m.From & 7)) ? from[..1] : twins.All(t => (t >> 3) != (m.From >> 3)) ? from[1..] : from) + (takes ? "x" : "") + PlaceName(m.To);
        }
        Play(m); if (InCheck) s += Moves.Count == 0 ? "#" : "+"; Back(); return s;
    }
}
