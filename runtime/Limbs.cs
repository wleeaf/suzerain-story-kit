using System.Numerics;

namespace ModKit.Runtime;

/// <summary>
/// What bends: a model held by bones (<see cref="Bent"/>), and an arm that reaches for a place (<see cref="Limb"/>). The
/// game ships without the calls that hand bones to the engine's own skinning, so the kit bends the models itself, and
/// only those whose bones moved. Game-independent, so MergeTest runs it too.
/// </summary>
public static class Bent
{
    /// <summary>The model's points, normals and tangents with its bones where they are now: each bone's matrix takes a
    /// point from the model as it was made to where the bone has it.</summary>
    public static void Bend(Glb.Part p, Matrix4x4[] bones, Vector3[] points, Vector3[] normals, Vector4[] tangents)
    {
        var j = p.Joints; var w = p.Weights;
        for (int i = 0; i < p.Points.Length; i++)
        {
            var v = p.Points[i]; var n = p.Normals[i]; Vector3 a = default, b = default, t = default; var tan = tangents != null ? p.Tangents[i] : default; var t3 = new Vector3(tan.X, tan.Y, tan.Z); var k = w[i];
            for (int q = 0; q < 4; q++)
            {
                float x = q == 0 ? k.X : q == 1 ? k.Y : q == 2 ? k.Z : k.W; if (x <= 0) continue; ref var m = ref bones[j[i * 4 + q]];
                a += Vector3.Transform(v, m) * x; b += Vector3.TransformNormal(n, m) * x; if (tangents != null) t += Vector3.TransformNormal(t3, m) * x;
            }
            points[i] = a; normals[i] = b.LengthSquared() > 1e-20f ? Vector3.Normalize(b) : n;
            if (tangents != null) tangents[i] = new(t.LengthSquared() > 1e-20f ? Vector3.Normalize(t) : t3, tan.W);
        }
    }
}

/// <summary>
/// An arm: two bones and what is at their end, a hand. It is told where the hand should be, and bends at the elbow to put
/// it there; the farther that is, the more the shoulder comes along, as a person leans over a table, so that the arm never
/// locks straight. Everything is in the
/// scene's own space.
/// </summary>
public sealed class Limb
{
    readonly Vector3 _shoulder, _pole; readonly float _upper, _lower; readonly Quaternion _upperMade, _lowerMade; readonly Matrix4x4 _upperFrame, _lowerFrame;

    /// <summary>The arm as it was made: its three joints, and how its two bones were turned.</summary>
    public Limb(Vector3 shoulder, Vector3 elbow, Vector3 wrist, Quaternion upper, Quaternion lower)
    {
        _shoulder = shoulder; _upper = (elbow - shoulder).Length(); _lower = (wrist - elbow).Length(); _upperMade = upper; _lowerMade = lower;
        if (_upper < 1e-4f || _lower < 1e-4f) throw new ArgumentException("the arm's bones have no length");
        var d = Vector3.Normalize(wrist - shoulder); var out_ = elbow - shoulder; out_ -= d * Vector3.Dot(out_, d);
        // A straight arm says nothing about which way its elbow goes: down, as an arm hangs.
        _pole = out_.Length() > .01f * _upper ? Vector3.Normalize(out_) : Down(d); var n = Vector3.Normalize(Vector3.Cross(d, _pole));
        _upperFrame = Frame(elbow - shoulder, n); _lowerFrame = Frame(wrist - elbow, n);
    }
    static Vector3 Down(Vector3 d) { var p = Math.Abs(d.Y) < .99f ? -Vector3.UnitY : Vector3.UnitZ; return Vector3.Normalize(p - d * Vector3.Dot(p, d)); }

    public Vector3 Shoulder => _shoulder;
    public readonly record struct Bend(Vector3 Shoulder, Quaternion Upper, Vector3 Elbow, Quaternion Lower);

    /// <summary>How the arm is when its wrist is there.</summary>
    public Bend To(Vector3 wrist)
    {
        var s = _shoulder; float far = (wrist - s).Length(), most = Most(far), least = Math.Abs(_upper - _lower) + (_upper + _lower) * .04f;
        if (far > most + 1e-5f) { s += Lean(wrist - s, most); far = (wrist - s).Length(); }
        var d = far > 1e-5f ? (wrist - s) / far : -_pole; if (far < least) { s = wrist - d * least; far = least; }
        var p = _pole - d * Vector3.Dot(_pole, d); p = p.LengthSquared() > 1e-6f ? Vector3.Normalize(p) : Down(d);
        float along = (_upper * _upper + far * far - _lower * _lower) / (2 * far), off = MathF.Sqrt(Math.Max(0, _upper * _upper - along * along));
        p = Clear(p, d, s + d * along, off, wrist.Y); var elbow = s + d * along + p * off; var n = Vector3.Normalize(Vector3.Cross(d, p));
        return new(s, Turn(_upperFrame, Frame(elbow - s, n)) * _upperMade, elbow, Turn(_lowerFrame, Frame(wrist - elbow, n)) * _lowerMade);
    }

    /// <summary>How long the arm makes itself for a place that far off: up to three quarters of it freely, then less and
    /// less, and never quite nine tenths, where the elbow is still clearly bent.</summary>
    float Most(float far) { float all = _upper + _lower, free = all * .76f, rest = all * .13f; return far <= free ? far : free + rest * (1 - MathF.Exp(-(far - free) / rest)); }

    /// <summary>How the shoulder moves so that what is that way comes within reach: a body leans from the waist, so it goes
    /// over and, the farther, the more down; only what is farther below or above than the arm is long takes it there straight.</summary>
    Vector3 Lean(Vector3 way, float reach)
    {
        float level = MathF.Sqrt(way.X * way.X + way.Z * way.Z), by = 0, down = 0, waist = (_upper + _lower) * 1.05f;
        for (int i = 0; i < 12; i++)
        {
            float tall = way.Y + down, left = reach > Math.Abs(tall) ? MathF.Sqrt(reach * reach - tall * tall) : 0, next = Math.Max(0, level - left); by = (by + next) / 2;
            float far = Math.Min(by, waist * .9f); down = Math.Min(waist - MathF.Sqrt(waist * waist - far * far), Math.Max(0, -way.Y) * .8f);
        }
        var v = level > 1e-5f ? new Vector3(way.X / level * by, -down, way.Z / level * by) : new Vector3(0, -down, 0); var rest = way - v; float l = rest.Length(); return l > reach ? v + rest * (1 - reach / l) : v;
    }

    /// <summary>Turns the way the elbow points up until the elbow is no lower than the hand, for a hand well below the shoulder:
    /// whoever reaches down over a table keeps the arm clear of what stands on it.</summary>
    Vector3 Clear(Vector3 p, Vector3 d, Vector3 on, float off, float hand)
    {
        float gap = _shoulder.Y - hand, all = _upper + _lower, least = hand - Math.Max(0, .4f * all - gap) * 3; if (off < 1e-4f) return p;
        var n = Vector3.Cross(d, p); float need = (least - on.Y) / off, a = p.Y, b = n.Y, r = MathF.Sqrt(a * a + b * b); if (a >= need || r < 1e-4f) return p;
        float up = MathF.Atan2(b, a), by = need >= r ? up : up - MathF.CopySign(MathF.Acos(need / r), up); return Vector3.Normalize(p * MathF.Cos(by) + n * MathF.Sin(by));
    }

    /// <summary>The same for a place in the scene when whoever the arm belongs to has been moved and turned.</summary>
    public Bend To(Vector3 wrist, in Owner o)
    {
        var b = To(o.Back(wrist)); return new(o.Out(b.Shoulder), Quaternion.Normalize(o.Turned * b.Upper), o.Out(b.Elbow), Quaternion.Normalize(o.Turned * b.Lower));
    }

    /// <summary>How far the one the arm belongs to has been moved and turned from how the file has them.</summary>
    public readonly struct Owner
    {
        readonly Vector3 _made, _now; public readonly Quaternion Turned;
        public Owner(Vector3 made, Quaternion madeTurn, Vector3 now, Quaternion nowTurn) { _made = made; _now = now; Turned = Quaternion.Normalize(nowTurn * Quaternion.Conjugate(madeTurn)); }
        public static readonly Owner Still = new(default, Quaternion.Identity, default, Quaternion.Identity);
        public Vector3 Out(Vector3 p) => _now + Way(p - _made);
        public Vector3 Back(Vector3 p) => _made + Vector3.Transform(p - _now, Quaternion.Conjugate(Turned));
        public Vector3 Way(Vector3 v) => Vector3.Transform(v, Turned);
    }

    /// <summary>A bone's way and the axis its elbow bends about, as a turn (rows are the axes).</summary>
    static Matrix4x4 Frame(Vector3 along, Vector3 axis) { var x = Vector3.Normalize(along); var y = Vector3.Cross(axis, x); return new(x.X, x.Y, x.Z, 0, y.X, y.Y, y.Z, 0, axis.X, axis.Y, axis.Z, 0, 0, 0, 0, 1); }
    static Quaternion Turn(Matrix4x4 from, Matrix4x4 to) => Quaternion.Normalize(Quaternion.CreateFromRotationMatrix(Matrix4x4.Transpose(from) * to));

    /// <summary>Raises the front of a hand that points along a way, by so many degrees.</summary>
    public static Quaternion Tip(Vector3 way, float degrees) { var level = new Vector3(way.X, 0, way.Z); return degrees == 0 || level.LengthSquared() < 1e-8f ? Quaternion.Identity : Quaternion.CreateFromAxisAngle(Vector3.Normalize(Vector3.Cross(level, Vector3.UnitY)), degrees * MathF.PI / 180); }
    /// <summary>From one thing to another without a jolt at either end, 0 to 1.</summary>
    public static float Smooth(float x) { x = Math.Clamp(x, 0, 1); return x * x * (3 - 2 * x); }
    /// <summary>What is left, that far on a way of so many seconds, of the speed something came with.</summary>
    public static Vector3 Carried(Vector3 speed, float seconds, float k) => speed * (seconds * k * (1 - k) * (1 - k));

    /// <summary>Where a hand is on its way, 0 to 1: up first, then over, then down onto the place.</summary>
    public static Vector3 Way(Vector3 from, Vector3 to, float lift, float k)
    {
        float over = lift > 0 ? Smooth((k - .1f) / .76f) : Smooth(k); var v = Vector3.Lerp(from, to, over); v.Y = from.Y + (to.Y - from.Y) * Smooth(k) + lift * MathF.Sin(MathF.PI * k); return v;
    }
}
