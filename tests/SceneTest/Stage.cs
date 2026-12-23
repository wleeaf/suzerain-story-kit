using System.Numerics;
using ModKit.Runtime;

/// <summary>The runtime's scene (Scene3DStage) without the game: the same rules for moves, poses, reaches and what follows
/// what, in a time of its own.</summary>
sealed class Stage : ISceneView
{
    public sealed class Thing
    {
        public int Id; public string Name; public Thing Up; public Vector3 P, S = Vector3.One; public Quaternion R = Quaternion.Identity, Made; public double Turned; public bool Gone, On = true; public Glb.Model Model; public Glb.Skin Skin;
        public Vector3 Size => Up == null ? S : S * Up.Size; public Quaternion Rot { get => Up == null ? R : Quaternion.Normalize(Up.Rot * R); set => R = Up == null ? value : Quaternion.Normalize(Quaternion.Conjugate(Up.Rot) * value); }
        public Vector3 Pos { get => Up == null ? P : Up.Out(P); set => P = Up == null ? value : Up.Into(value); }
        public Vector3 Out(Vector3 p) => Pos + Vector3.Transform(p * Size, Rot); public Vector3 Into(Vector3 w) => Vector3.Transform(w - Pos, Quaternion.Conjugate(Rot)) / Size;
        public bool Seen => !Gone && On && (Up == null || Up.Seen); public bool Is(Thing o) { for (var t = this; t != null; t = t.Up) if (t == o) return true; return false; }
        public Matrix4x4 World => Matrix4x4.CreateScale(Size) * Matrix4x4.CreateFromQuaternion(Rot) * Matrix4x4.CreateTranslation(Pos);
    }
    sealed class Going { public Thing What; public Arm Arm; public Vector3 From, To; public double Since; public float Time, Lift, TurnFrom, TurnTo, TipFrom, Joins; public Vector3 Speed; public Func<double, Held> Own; public Action Done; }
    sealed class Arm { public Thing Owner, Upper, Lower, Hand, Grip; public Limb Limb; public Quaternion LowerMade, HandTurn; public Vector3 Way, At, Speed; public float Turn, Tip; public double Moved; }
    sealed class Posing { public List<(Glb.Track track, Vector4 from, Vector4 to)> Tracks = new(); public double Since; public float Time; public Action Done; }
    sealed class Following { public Thing What, Of; public Vector3 At; public Quaternion Turn; public bool Upright; }
    readonly Glb _glb; public readonly List<Thing> Things = new(); readonly List<Going> _going = new(); readonly List<Posing> _posing = new(); readonly List<Following> _following = new(); readonly Dictionary<Thing, Arm> _arms = new();
    readonly List<(double at, Action done)> _later = new(); public double Now; public string Ended; public readonly List<string> Sounds = new(); public Action<string> Told = _ => { }; public Action<int> Answer; public IReadOnlyList<SceneButton> Shown = Array.Empty<SceneButton>();
    /// <summary>The last pose of each arm, to say what it was doing.</summary>
    public readonly Dictionary<string, string> Last = new();
    public Stage(Glb glb)
    {
        _glb = glb; foreach (var n in glb.Nodes) Things.Add(new Thing { Id = Things.Count, Name = n.Name, P = n.At, R = n.Turn, S = n.Scale, Model = n.Model >= 0 ? glb.Models[n.Model] : null, Skin = n.Skin >= 0 ? glb.Skins[n.Skin] : null });
        for (int i = 0; i < Things.Count; i++) if (glb.Nodes[i].Parent >= 0) Things[i].Up = Things[glb.Nodes[i].Parent]; foreach (var t in Things) t.Made = t.Rot;
    }
    static Spot Out(Vector3 v) => new(-v.X, -v.Z, v.Y); static Vector3 In(Spot s) => new(-(float)s.X, (float)s.Z, -(float)s.Y);
    public void Step(double dt)
    {
        Now += dt; for (int i = 0; i < _later.Count; i++) if (Now >= _later[i].at) { var d = _later[i].done; _later.RemoveAt(i--); d(); }
        List<Action> done = new();
        for (int i = _posing.Count - 1; i >= 0; i--)
        {
            var p = _posing[i]; float k = p.Time <= 0 ? 1 : (float)Math.Min(1, (Now - p.Since) / p.Time), e = k * k * (3 - 2 * k);
            foreach (var (t, from, to) in p.Tracks) { if (t.What != Glb.What.Turn) { Set(t, Vector4.Lerp(from, to, e)); continue; } var q = Quaternion.Slerp(new(from.X, from.Y, from.Z, from.W), new(to.X, to.Y, to.Z, to.W), e); Set(t, new(q.X, q.Y, q.Z, q.W)); }
            if (k >= 1) { _posing.RemoveAt(i); done.Add(p.Done); }
        }
        for (int i = _going.Count - 1; i >= 0; i--)
        {
            var g = _going[i]; float k = g.Time <= 0 ? 1 : (float)Math.Min(1, (Now - g.Since) / g.Time), e = k * k * (3 - 2 * k);
            if (g.Own != null) Along(g);
            else if (g.Arm != null) { g.Arm.At = Limb.Way(g.From, g.To, g.Lift, k) + Limb.Carried(g.Speed, g.Time, k); g.Arm.Turn = g.TurnFrom + (g.TurnTo - g.TurnFrom) * e; g.Arm.Tip = g.TipFrom * (1 - e); } else g.What.Pos = Vector3.Lerp(g.From, g.To, e) + new Vector3(0, g.Lift * MathF.Sin(MathF.PI * e), 0);
            if (k >= 1) { if (g.Arm == null) g.What.Pos = g.To; _going.RemoveAt(i); done.Add(g.Done); }
        }
        foreach (var a in _arms.Values) Solve(a);
        foreach (var f in _following) { if (f.What.Gone || f.Of.Gone) continue; f.What.Pos = f.Of.Pos + Vector3.Transform(f.At, f.Of.Rot); if (!f.Upright) f.What.Rot = f.Of.Rot * f.Turn; }
        foreach (var d in done) d?.Invoke();
    }
    void Set(Glb.Track k, Vector4 v) { var t = Things[k.Node]; if (k.What == Glb.What.Place) t.P = new(v.X, v.Y, v.Z); else if (k.What == Glb.What.Size) t.S = new(v.X, v.Y, v.Z); else { var q = new Quaternion(v.X, v.Y, v.Z, v.W); if (_arms.TryGetValue(t, out var a)) a.HandTurn = q; else t.R = q; } }
    Vector4 Get(Glb.Track k) { var t = Things[k.Node]; if (k.What == Glb.What.Place) return new(t.P, 0); if (k.What == Glb.What.Size) return new(t.S, 0); var q = _arms.TryGetValue(t, out var a) ? a.HandTurn : t.R; return new(q.X, q.Y, q.Z, q.W); }
    static Quaternion Up(float degrees) => Quaternion.CreateFromAxisAngle(Vector3.UnitY, degrees * MathF.PI / 180);
    void Solve(Arm a)
    {
        var o = OwnerOf(a); var hand = Up(-a.Turn) * Limb.Tip(o.Way(a.Way), a.Tip) * (o.Turned * a.LowerMade) * a.HandTurn; var b = a.Limb.To(a.At - Vector3.Transform(a.Grip.P, hand), o); a.Upper.Pos = b.Shoulder; a.Upper.Rot = b.Upper; a.Lower.Rot = b.Lower; a.Hand.Rot = hand;
    }
    Limb.Owner OwnerOf(Arm a) { if (a.Owner == null) return Limb.Owner.Still; var (at, turn) = MadeAt(a.Owner.Id); return new(at, turn, a.Owner.Pos, a.Owner.Rot); }
    (Vector3 at, Quaternion turn) MadeAt(int node) { var n = _glb.Nodes[node]; if (n.Parent < 0) return (n.At, n.Turn); var (at, turn) = MadeAt(n.Parent); return (at + Vector3.Transform(n.At, turn), turn * n.Turn); }
    Arm ArmOf(Thing grip)
    {
        var hand = grip.Up; if (hand != null && _arms.TryGetValue(hand, out var a)) return a; var lower = hand?.Up; var upper = lower?.Up; if (upper == null) throw new ArgumentException($"\"{grip.Name}\" can't reach");
        var (s, su) = MadeAt(upper.Id); var (e, el) = MadeAt(lower.Id); var (w, _) = MadeAt(hand.Id);
        return _arms[hand] = new Arm { Owner = upper.Up, Upper = upper, Lower = lower, Hand = hand, Grip = grip, Limb = new Limb(s, e, w, su, el), LowerMade = el, HandTurn = hand.R, Way = MadeAt(grip.Id).at - s, At = grip.Pos };
    }
    void Halt(Thing t) { for (int i = _going.Count - 1; i >= 0; i--) if (_going[i].What == t) { var g = _going[i]; _going.RemoveAt(i); g.Done(); } }
    public bool Open => Ended == null; public int Find(string name) => Things.Find(x => x.Name == name && !x.Gone)?.Id ?? -1; public Spot Place(int id) => Out(Things[id].Pos);
    public void Put(int id, Spot at) { var t = Things[id]; if (t.Gone) return; Halt(t); _following.RemoveAll(f => f.What == t); t.Pos = In(at); }
    public double Turned(int id) => Things[id].Turned; public void Turn(int id, double d) { var t = Things[id]; t.Turned = d; t.Rot = Up(-(float)d) * t.Made; }
    bool ISceneView.Shown(int id) => Things[id].Seen; public void Show(int id, bool on) => Things[id].On = on; public void Clickable(int id, bool on, string label) { } public void Bright(int id, bool on) { } public void Brightens(int id, bool on) { }
    public int Copy(int id, string name)
    {
        Thing One(Thing f, Thing up) { var t = new Thing { Id = Things.Count, Name = up == null ? name : f.Name, Up = up, Made = f.Made, Turned = f.Turned, Model = f.Model, P = up == null ? f.Pos : f.P, R = up == null ? f.Rot : f.R, S = up == null ? f.Size : f.S, On = up == null || f.On }; Things.Add(t); foreach (var c in Things.Where(x => x.Up == f && !x.Gone).ToArray()) One(c, t); return t; }
        return One(Things[id], null).Id;
    }
    public int Disc(Spot at, double r, string c, double h) { Things.Add(new Thing { Id = Things.Count, Name = "", P = In(at) }); return Things.Count - 1; }
    public void Remove(int id) { var t = Things[id]; Halt(t); foreach (var x in Things) if (x.Is(t)) x.Gone = true; }
    public void Move(int id, Spot to, double s, double lift, Action done) { var t = Things[id]; if (t.Gone) { done(); return; } Halt(t); _following.RemoveAll(f => f.What == t); _going.Add(new Going { What = t, From = t.Pos, To = In(to), Since = Now, Time = (float)s, Lift = (float)lift, Done = done }); }
    public void Reach(int id, Spot to, double seconds, double lift, double? turn, double aside, Action done)
    {
        var t = Things[id]; var a = ArmOf(t); var from = t.Pos; for (int i = _going.Count - 1; i >= 0; i--) if (_going[i].Arm == a) { var g = _going[i]; _going.RemoveAt(i); g.Done?.Invoke(); }
        a.Grip = t; a.At = from; var at = In(to); var o = OwnerOf(a); var s = o.Out(a.Limb.Shoulder); var made = o.Way(a.Way); double Angle(double x, double z) => Math.Atan2(-z, -x) * 180 / Math.PI; double by = turn ?? .6 * Math.IEEERemainder(Angle(at.X - s.X, at.Z - s.Z) - Angle(made.X, made.Z), 360); by += aside;
        _going.Add(new Going { What = t, Arm = a, From = from, To = at, TurnFrom = a.Turn, TurnTo = (float)by, TipFrom = a.Tip, Speed = Now - a.Moved < .1 ? a.Speed : default, Since = Now, Time = (float)seconds, Lift = (float)lift, Done = done }); a.Speed = default;
    }
    public void Reach(int id, Func<double, Held> way, double seconds, double joins, Action done)
    {
        var t = Things[id]; var a = ArmOf(t); var from = t.Pos; for (int i = _going.Count - 1; i >= 0; i--) if (_going[i].Arm == a) { var g = _going[i]; _going.RemoveAt(i); g.Done?.Invoke(); }
        a.Grip = t; a.At = from; a.Speed = default; a.Moved = Now; _going.Add(new Going { What = t, Arm = a, Own = way, From = from, TurnFrom = a.Turn, TipFrom = a.Tip, Joins = (float)joins, Since = Now, Time = (float)seconds, Done = done });
    }
    void Along(Going g)
    {
        float t = (float)Math.Min(Now - g.Since, g.Time), k = g.Joins <= 0 ? 1 : Limb.Smooth(t / g.Joins); var a = g.Arm; var h = g.Own(t);
        var at = Vector3.Lerp(g.From, In(h.Place), k); double dt = Now - a.Moved; if (dt > 1e-4) { a.Speed = (at - a.At) / (float)dt; a.Moved = Now; }
        a.At = at; a.Turn = g.TurnFrom + ((float)h.Turn - g.TurnFrom) * k; a.Tip = g.TipFrom + ((float)h.Tip - g.TipFrom) * k;
    }
    public bool Play(string m, Action done) => false;
    public bool Pose(string movement, double seconds, double at, Action done)
    {
        var c = _glb.Clips.FirstOrDefault(x => x.Name == movement); if (c == null) return false; var p = new Posing { Since = Now, Time = (float)seconds, Done = done };
        foreach (var k in c.Tracks) { foreach (var o in _posing) o.Tracks.RemoveAll(x => x.track.Node == k.Node && x.track.What == k.What); var v = Glb.Clip.At(k, (float)(c.Length * Math.Clamp(at, 0, 1))); p.Tracks.Add((k, Get(k), new Vector4(v.X, v.Y, v.Z, v.W))); }
        var w = movement.Split(' '); if (w.Length > 2) Last[w[0] + " " + w[1]] = movement; _posing.Add(p); return true;
    }
    public void Follow(int id, int other, bool upright) { var t = Things[id]; _following.RemoveAll(f => f.What == t); if (other < 0) return; Halt(t); var o = Things[other]; var back = Quaternion.Conjugate(o.Rot); _following.Add(new Following { What = t, Of = o, At = Vector3.Transform(t.Pos - o.Pos, back), Turn = back * t.Rot, Upright = upright }); }
    public double Height(int id) { var t = Things[id]; float top = t.Pos.Y; foreach (var o in Things) if (!o.Gone && o.Is(t) && o.Model != null) foreach (var p in o.Model.Parts) foreach (var v in p.Points) top = Math.Max(top, o.Out(v).Y); return top - t.Pos.Y; }
    public void After(double s, Action done) => _later.Add((Now + s, done));
    public double SoundTakes => .1; public int Sound(string k, double v, double p, double wait, Action done) { Sounds.Add(k); Told($"sound {k}{(wait > 0 ? $" in {wait:0.00}" : "")}"); _later.Add((Now + wait + (Lasts?.Invoke(k) ?? 1), done)); return Sounds.Count; } public Func<string, double> Lasts; public void Hush(int id) { } public void Music(double v, double s) => Told($"music at {v}");
    public void Say(string t, string s) { if (t != "") Told($"{s}: {t}"); } public void Ask(string q, string[] o, Action<int> a) => Answer = a; public void Buttons(IReadOnlyList<SceneButton> b) => Shown = b.ToArray(); public void End(string r) => Ended = r;

    /// <summary>How far each wrist is bent: the angle between the forearm and the hand.</summary>
    public IEnumerable<(string who, double bent)> Wrists() { foreach (var a in _arms.Values) { var f = Vector3.Normalize(a.Hand.Pos - a.Lower.Pos); var k = Things.Find(t => t.Up == a.Hand && t.Name.EndsWith("middle_01")); if (k == null) continue; var h = Vector3.Normalize(k.Pos - a.Hand.Pos); yield return (string.Join(" ", a.Hand.Name.Split(' ')[..^1]), Math.Acos(Math.Clamp(Vector3.Dot(f, h), -1, 1)) * 180 / Math.PI); } }

    /// <summary>What an arm's meshes look like now, in the scene.</summary>
    public IEnumerable<(Thing of, Vector3[] points)> Bent()
    {
        foreach (var t in Things)
        {
            if (t.Skin == null || t.Model == null || !t.Seen) continue; Matrix4x4.Invert(t.World, out var home); var bones = t.Skin.Bones.Select((b, i) => t.Skin.Into[i] * Things[b].World * home).ToArray();
            foreach (var p in t.Model.Parts) { var pts = new Vector3[p.Points.Length]; ModKit.Runtime.Bent.Bend(p, bones, pts, new Vector3[pts.Length], null); var w = t.World; for (int i = 0; i < pts.Length; i++) pts[i] = Vector3.Transform(pts[i], w); yield return (t, pts); }
        }
    }
}
