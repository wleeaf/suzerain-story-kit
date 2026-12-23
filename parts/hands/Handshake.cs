// Two people shake hands: copy this file into your mod's code/ folder.
//   var shake = new Handshake(scene, new(his, "his clasp", "his offer", "his shake"), new(mine, "my clasp", "my offer", "my shake")) { At = new Spot(0, 0, 1) };
//   await shake.Meet();      // the first holds out his hand, the other takes it, and they shake
//   await shake.Part();      // they let go, and both hands go back to where they rest
// The 3D file needs, for each of the two hands (right with right): an object of the wrist where the palms meet ("clasp"), so
// placed that both hands fit when their clasps are in one place and the other is turned half around; and two poses, the
// hand held out and the hand closed around the other.
using System;
using System.Threading.Tasks;
using StoryKit;

/// <summary>A handshake as people do it: one hand waits in the air while the other comes; they meet moving, not after a stop;
/// the arms swing from the elbows, each time less, one leading; and they stay together until somebody lets go.</summary>
public sealed class Handshake
{
    /// <summary>One of the two: the hand, its object where the palms meet, and what the two poses are called.</summary>
    public sealed record Side(Hand Hand, string Clasp, string Offer, string Shake);

    readonly Scene3D _scene; readonly Side[] _of; readonly SceneObject[] _clasp;
    /// <param name="first">Holds out his hand.</param><param name="second">Takes it.</param>
    public Handshake(Scene3D scene, Side first, Side second) { _scene = scene; _of = new[] { first, second }; _clasp = new[] { scene[first.Clasp], scene[second.Clasp] }; }

    /// <summary>Where they meet.</summary>
    public Spot At;
    /// <summary>The way the first one's hand points: 0 is along y, 180 against it. Set by how the file has the two hands: which
    /// one comes from the front (smaller y) of <see cref="At"/>.</summary>
    public bool FirstFromBehind;
    /// <summary>How far down the first swing goes, in metres; how long a swing down and up takes, in seconds; how many there are.</summary>
    public double Deep = 0.068, Swing = 0.50, Swings = 2.5;
    /// <summary>How much higher the hands go on their way there, over what stands between.</summary>
    public double Over = 0.07;
    /// <summary>Called a little before the palms meet, with the seconds that are left: for the sound of it (the last argument of
    /// scene.Sound).</summary>
    public Action<double> Meets = _ => { };
    /// <summary>Called when a hand sets out (0 the first, 1 the second).</summary>
    public Action<int> SetsOut = _ => { };

    const double Length = 0.40;    // from an elbow to the palm
    const double Second = 0.42;    // the other sees the hand and comes
    const double Touch = 1.32;     // the webs of the thumbs meet
    readonly Random _any = new(); double _parts = double.MaxValue, _nod = double.MaxValue, _now, _late;

    // Without a jolt at either end, and with the speed people's hands have in between.
    static double Goes(double t, double from, double takes) { double k = Math.Clamp((t - from) / takes, 0, 1); return k * k * k * (10 + k * (6 * k - 15)); }
    static double Swung(double t, double deep, double swing, double times)
    {
        if (t <= 0 || t >= swing * times) return 0; double k = t / (swing * times);
        // Quick at first, then slower and smaller, and it ends in rest instead of stopping.
        double turn = 2 * Math.PI * times * (1.18 * k - 0.18 * k * k); return -deep * Math.Sin(turn) * Math.Exp(-1.5 * k) * Goes(t, 0, 0.16) * (1 - Goes(t, swing * times * 0.72, swing * times * 0.28));
    }

    /// <summary>How high the joined hands are over where they met.</summary>
    double Height(double t) => 0.006 * Goes(t, Touch - 0.22, 0.26) * (1 - Goes(t, Touch + 0.1, 0.3)) + Swung(t - Touch - 0.07, Deep, Swing, Swings) + Swung(t - _nod, Deep * 0.42, Swing * 0.95, 1.5) - 0.012 * Goes(t, _parts, 0.45)
        + 0.0012 * Math.Sin(t * 2.1) * Goes(t, Touch + 0.6, 0.6);

    Held Where(int who, double t)
    {
        double from = FirstFromBehind == (who == 0) ? 1 : -1;   // which side he comes from
        // How far he still is from the other's hand: the first waits in the air and then comes the rest of the way as the
        // other arrives; the other doesn't stop on the way.
        double gap = who == 0 ? 0.125 * (1 - Goes(t, Touch - 0.42, 0.46)) : 0.20 * (1 - Goes(t, Touch - 0.62, 0.66));
        double leaves = _parts + 0.12 + 0.05 * who, off = Math.Max(0, t - leaves); gap += 0.9 * off * off;
        // A little air between the palms until the thumbs have met, and again as they come apart.
        double air = 0.024 - 0.010 * Goes(t, Touch - 0.45, 0.35) - 0.014 * Goes(t, Touch - 0.03, 0.14) + 0.014 * Goes(t, _parts + 0.02, 0.16);
        double wait = who == 0 ? -0.004 * Math.Sin(Math.Clamp((t - 0.7) / 0.6, 0, 1) * Math.PI) : 0.016 * (1 - Goes(t, Touch - 0.3, 0.3)), high = Height(t);
        // The forearm swings about its elbow, so the hand points down as it goes down, a moment later in the one who is led.
        double tip = Height(t - 0.012 - 0.035 * who) / Length * 180 / Math.PI * (who == 0 ? 0.85 : 0.6) + 7 * gap / 0.2 * (who == 0 ? 0.35 : 1);
        // On its way there it goes over what stands on the table.
        double set = t - (who == 0 ? 0 : _late), over = Over * Math.Sin(Math.PI * Math.Clamp(set / 0.8, 0, 1));
        return new Held(At + new Spot(-from * air, from * gap, high + wait + over), 0, tip);
    }

    /// <summary>Until they have shaken hands. They hold on; <see cref="Part"/> lets go.</summary>
    public async Task Meet()
    {
        _parts = _nod = double.MaxValue; for (int i = 0; i < 2; i++) _of[i].Hand.Still(); _now = 0;
        SetsOut(0); Pose(0, _of[0].Offer, 0.6); _ = _clasp[0].Reach(t => Where(0, _now = t), 600, 0.85);
        await _scene.Wait(Second); _late = _now; SetsOut(1); Pose(1, _of[1].Offer, 0.55); _ = _clasp[1].Reach(t => Where(1, t + _late), 600, Touch - Second - 0.12);
        double left = Touch - 0.3 - _now; await _scene.Wait(left); Meets(0.3 + 0.07);
        // The one who came closes first; neither closes all at once.
        await _scene.Wait(0.29); Pose(1, _of[1].Shake, 0.24); await _scene.Wait(0.04); Pose(0, _of[0].Shake, 0.26);
        await _scene.Wait(Swing * Swings);
    }
    /// <summary>One small shake more, as with a word that is meant.</summary>
    public void Nod() => _nod = _now + 0.02;
    /// <summary>They let go and draw back; done when both hands are on their way to where they rest.</summary>
    public async Task Part()
    {
        _parts = _now; Pose(1, _of[1].Offer, 0.34); await _scene.Wait(0.05); Pose(0, _of[0].Offer, 0.36); await _scene.Wait(0.35); _of[0].Hand.Back(lift: 0.8 * Over); await _scene.Wait(0.05); _of[1].Hand.Back(lift: 0.8 * Over);
    }

    void Pose(int who, string how, double seconds) => _ = _scene.Pose(how, seconds);
}
