// Draughts (checkers, the English and American rules) for a Story Kit table: copy this file into your mod's code/ folder.
// The 3D file needs four objects: "dark man", "dark king", "light man" and "light king". Dark moves first.
using System;
using System.Collections.Generic;
using System.Linq;
using StoryKit.Tabletop;

/// <summary>Draughts on 8 by 8: men step forward, kings both ways, taking is a must, and a piece that took goes on while
/// it can (each jump is a move of its own, and the turn stays). Places 0 to 63, row by row from dark's side; only the
/// dark squares are used.</summary>
public sealed class Draughts : TableGame
{
    readonly sbyte[] _at = new sbyte[64];   // 1 dark man, 2 dark king; light's are negative
    readonly Stack<(Move move, sbyte piece, int taken, sbyte was, int side, int chain, int quiet, ulong key)> _made = new();
    int _side, _chain = -1, _quiet; ulong _key; List<Move> _moves;

    public Draughts() { for (int i = 0; i < 64; i++) if (Used(i)) Set(i, (sbyte)(i < 24 ? 1 : i >= 40 ? -1 : 0)); }
    Draughts(Draughts o) { Array.Copy(o._at, _at, 64); (_side, _chain, _quiet, _key) = (o._side, o._chain, o._quiet, o._key); foreach (var m in o._made.Reverse()) _made.Push(m); }
    static bool Used(int i) => ((i >> 3) + (i & 7)) % 2 == 0;
    void Set(int i, sbyte p) { _key ^= Mark(_at[i], i) ^ Mark(p, i); _at[i] = p; }
    static ulong Mark(int p, int i) { if (p == 0) return 0; ulong z = (ulong)((p + 3) * 64 + i) * 0x9E3779B97F4A7C15; z = (z ^ z >> 30) * 0xBF58476D1CE4E5B9; z = (z ^ z >> 27) * 0x94D049BB133111EB; return z ^ z >> 31; }

    public override int Places => 64;
    public override string PlaceName(int i) => $"{(char)('a' + (i & 7))}{(i >> 3) + 1}";
    public override string At(int i) => _at[i] switch { 1 => "dark man", 2 => "dark king", -1 => "light man", -2 => "light king", _ => null };
    public override int Turn => _side;
    public override int Played => _made.Count;
    public override TableGame Copy() => new Draughts(this);
    public override Ending Over => Moves.Count == 0 ? new(1 - _side, "no moves left") : _quiet >= 80 ? new(null, "nothing taken for forty moves") : null;

    public override IReadOnlyList<Move> Moves
    {
        get
        {
            if (_moves != null) return _moves;
            var jumps = new List<Move>(); var steps = new List<Move>();
            for (int i = 0; i < 64; i++)
            {
                int p = _side == 0 ? _at[i] : -_at[i]; if (p <= 0 || _chain >= 0 && i != _chain) continue; int up = _side == 0 ? 1 : -1;
                for (int way = 0; way < (p == 2 ? 4 : 2); way++)
                {
                    int dr = way < 2 ? up : -up, dc = way % 2 == 0 ? 1 : -1, r = (i >> 3) + dr, c = (i & 7) + dc; if (r is < 0 or > 7 || c is < 0 or > 7) continue; int on = _at[r * 8 + c];
                    if (on == 0) { steps.Add(new(i, r * 8 + c)); continue; }
                    int r2 = r + dr, c2 = c + dc; if ((on > 0 ? 0 : 1) != _side && r2 is >= 0 and < 8 && c2 is >= 0 and < 8 && _at[r2 * 8 + c2] == 0) jumps.Add(new(i, r2 * 8 + c2));
                }
            }
            return _moves = jumps.Count > 0 || _chain >= 0 ? jumps : steps;
        }
    }

    static int Over_(Move m) => Math.Abs((m.From >> 3) - (m.To >> 3)) == 2 ? (m.From + m.To) / 2 : -1;

    public override void Play(Move m)
    {
        var p = _at[m.From]; int mid = Over_(m); _made.Push((m, p, mid, mid >= 0 ? _at[mid] : (sbyte)0, _side, _chain, _quiet, _key));
        bool crowned = Math.Abs(p) == 1 && (m.To >> 3) == (_side == 0 ? 7 : 0);
        Set(m.From, 0); Set(m.To, crowned ? (sbyte)(p * 2) : p); if (mid >= 0) Set(mid, 0);
        _quiet = mid >= 0 || Math.Abs(p) == 1 ? 0 : _quiet + 1; _moves = null; _chain = -1;
        if (mid >= 0 && !crowned) { _chain = m.To; if (Moves.Count > 0) return; _chain = -1; _moves = null; }   // it goes on taking
        _side ^= 1;
    }

    public override void Back()
    {
        var w = _made.Pop(); _at[w.move.To] = 0; _at[w.move.From] = w.piece; if (w.taken >= 0) _at[w.taken] = w.was;
        (_side, _chain, _quiet, _key, _moves) = (w.side, w.chain, w.quiet, w.key, null);
    }

    public override ulong Key => _key ^ (_side == 1 ? 0xD6E8FEB86659FD93 : 0) ^ (_chain >= 0 ? Mark(3, _chain) : 0);
    public override bool Forcing(Move m) => Over_(m) >= 0;
    public override int Promise(Move m) => (Over_(m) >= 0 ? 1000 : 0) + (Math.Abs(_at[m.From]) == 1 && (m.To >> 3) is 0 or 7 ? 500 : 0);
    public override int Score()
    {
        int v = 0; for (int i = 0; i < 64; i++) { int p = _at[i]; if (p == 0) continue; int s = p > 0 ? 1 : -1, up = p > 0 ? i >> 3 : 7 - (i >> 3), c = i & 7; v += s * (Math.Abs(p) == 2 ? 160 + (c is > 1 and < 6 ? 5 : 0) : 100 + up * 3 + (up == 0 ? 8 : 0)); }
        return _side == 0 ? v : -v;
    }
}
