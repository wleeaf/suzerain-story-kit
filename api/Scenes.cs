using System;
using System.Collections.Generic;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;

namespace StoryKit;

/// <summary>
/// 3D scenes run by code. The scene itself is a <c>.glb</c> file and an entry in <c>kit/Scene3D.json</c>
/// (docs/mod-format.md, Scene3D) with <c>"code": true</c>; a conversation plays it, and this is where the mod's code
/// takes over:
/// <code>
/// Scenes.Opened += scene =>
/// {
///     if (scene.Name != "safe") return;
///     var dial = scene["dial"];
///     dial.Clickable = true; dial.Label = "The dial";
///     scene.Clicked += async click => { await dial.MoveTo(dial.Place + new Spot(0, 0, 0.1), 0.5); scene.End("open"); };
/// };
/// </code>
/// When the scene goes away (its end, a loaded save), whatever waits for it with <c>await</c> stops there.
/// </summary>
public static class Scenes
{
    static readonly Hook<Action<Scene3D>> _opened = new("Scenes.Opened");

    /// <summary>A scene is built and about to be shown (the screen is still dark, so set it up here).</summary>
    public static event Action<Scene3D> Opened { add => _opened.Add(value, Assembly.GetCallingAssembly()); remove => _opened.Remove(value); }

    /// <summary>The scene that is open, or null.</summary>
    public static Scene3D Current { get; private set; }

    internal static Scene3D Open(ISceneView view, string name) { var s = Current = new Scene3D(view, name); _opened.Fire(h => h(s)); return s; }
    internal static void Gone(Scene3D s) { if (s == null) return; s.Leave(); if (Current == s) Current = null; }
    /// <summary>How many errors that mod's code has had.</summary>
    internal static int Errors(string mod) { foreach (var o in KitCore.Owners.Values) if (o.Mod.Id == mod) return o.Errors; return 0; }
    /// <summary>Whether that mod's code is there to run a scene.</summary>
    internal static bool Heard(string mod) => _opened.AnyOf(o => o != null && !o.Disabled && o.Mod.Id == mod);
}

/// <summary>A place in a scene, in metres, with the numbers Blender shows: X to the right, Y away, Z up.</summary>
public readonly record struct Spot(double X, double Y, double Z)
{
    /// <summary>One place moved by another.</summary>
    public static Spot operator +(Spot a, Spot b) => new(a.X + b.X, a.Y + b.Y, a.Z + b.Z);
    /// <summary>The way from one place to another.</summary>
    public static Spot operator -(Spot a, Spot b) => new(a.X - b.X, a.Y - b.Y, a.Z - b.Z);
    /// <summary>Longer or shorter.</summary>
    public static Spot operator *(Spot a, double k) => new(a.X * k, a.Y * k, a.Z * k);
    /// <summary>How far apart two places are.</summary>
    public double To(Spot o) { var d = this - o; return Math.Sqrt(d.X * d.X + d.Y * d.Y + d.Z * d.Z); }
}

/// <summary>Where a hand is on a way of your own (<see cref="SceneObject.Reach(Func{double, Held}, double, double)"/>), and how it is turned there.</summary>
/// <param name="Turn">Around the upright axis, in degrees from how it was made (and its owner turned).</param>
/// <param name="Tip">How far its front is raised, in degrees; below 0 it points down.</param>
public readonly record struct Held(Spot Place, double Turn = 0, double Tip = 0);

/// <summary>A click in a scene: on what, and where exactly.</summary>
public sealed class SceneClick
{
    /// <summary>The clickable object (a part answers for the object it belongs to).</summary>
    public SceneObject Object { get; }
    /// <summary>The point of it that was clicked.</summary>
    public Spot At { get; }
    internal SceneClick(SceneObject o, Spot at) { Object = o; At = at; }
}

/// <summary>An open 3D scene. Everything here is for the game's main thread (events and what follows an await are).
/// Once the scene has ended, calls do nothing.</summary>
public sealed class Scene3D
{
    readonly ISceneView _view;
    readonly Dictionary<int, SceneObject> _objects = new();
    readonly Hook<Action<SceneClick>> _clicked = new("Scene3D.Clicked");
    readonly CancellationTokenSource _closed = new();
    readonly List<SceneButton> _buttons = new();
    bool _gone;

    internal Scene3D(ISceneView view, string name) { _view = view; Name = name; }

    /// <summary>The scene's name in kit/Scene3D.json.</summary>
    public string Name { get; }
    /// <summary>False once it has ended.</summary>
    public bool IsOpen => !_gone && _view.Open;
    /// <summary>Cancelled when the scene goes away: for long work of your own on another thread.</summary>
    public CancellationToken Closed => _closed.Token;

    /// <summary>An object of the file by its name; an error when there is none.</summary>
    public SceneObject this[string name] => Find(name) ?? throw new ArgumentException($"The scene {Name} has no object \"{name}\".");
    /// <summary>An object of the file by its name, or null.</summary>
    public SceneObject Find(string name) { int i = _view.Find(name); return i < 0 ? null : Object(i, name); }
    internal SceneObject Object(int id, string name) { if (!_objects.TryGetValue(id, out var o)) _objects[id] = o = new SceneObject(this, _view, id, name); return o; }

    /// <summary>The player clicked something clickable (<see cref="SceneObject.Clickable"/>, or a click in the scene's
    /// own entry, after its steps).</summary>
    public event Action<SceneClick> Clicked { add => _clicked.Add(value, Assembly.GetCallingAssembly()); remove => _clicked.Remove(value); }

    /// <summary>A line at the bottom of the screen, until the next one; "" takes it away.</summary>
    /// <param name="speaker">Who says it, shown above it.</param>
    /// <param name="voice">A sound of the mod (see <see cref="Sound"/>) that is this line spoken. The next line, spoken or
    /// not, cuts it short. The answer is that sound, to wait for its end.</param>
    public SceneSound Say(string text, string speaker = null, string voice = null) { var who = Assembly.GetCallingAssembly(); if (IsOpen) _view.Say(text ?? "", speaker); _voice?.Stop(); return _voice = Make(voice, 1, 1, who); }
    SceneSound _voice;

    /// <summary>Plays a sound of the mod: audio/&lt;name&gt;.ogg or .wav, by its name alone. It is as loud as the player
    /// has sound effects, and stops with the scene.</summary>
    /// <param name="volume">0 to 1.</param><param name="pitch">2 is an octave higher and twice as fast.</param>
    /// <param name="after">In how many seconds it should be heard: it starts as much earlier as sound needs to the player's
    /// ears (<see cref="SoundTakes"/>). For what is heard at the moment something is seen: a thing that lands, a door that shuts.
    /// Left out, it starts at once and is heard that much later.</param>
    public SceneSound Sound(string name, double volume = 1, double pitch = 1, double after = 0) => Make(name, volume, pitch, Assembly.GetCallingAssembly(), Math.Max(0, after - SoundTakes));
    /// <summary>How long a sound takes from being started to being heard, in seconds: what the game itself needs, and
    /// <see cref="SoundDelay"/>.</summary>
    public double SoundTakes => IsOpen ? _view.SoundTakes + SoundDelay : 0;
    /// <summary>What the player's own device adds to that, in seconds. The game can't know it: wireless headphones need a
    /// fifth of a second or so. Ask the player, in your mod's options.</summary>
    public double SoundDelay { get => _soundDelay; set => _soundDelay = Math.Clamp(value, 0, .5); }
    double _soundDelay;
    /// <summary>How loud the game's own music is while the scene is open, as a part of how loud the player has it: 0 is
    /// silent, 1 as it was. It comes back by itself when the scene goes away.</summary>
    public void Music(double volume, double seconds = 1.5) { if (IsOpen) _view.Music(Math.Clamp(volume, 0, 1), Math.Max(0, seconds)); }
    SceneSound Make(string name, double volume, double pitch, Assembly who, double wait = 0)
    {
        if (string.IsNullOrEmpty(name) || !IsOpen) return new SceneSound(_view, -1, Task.CompletedTask);
        var t = new TaskCompletionSource<bool>(); var mod = KitCore.OwnerOf(who)?.Mod.Id; int id = _view.Sound(name.StartsWith("mod:") || mod == null ? name : $"mod:{mod}/{name}", Math.Clamp(volume, 0, 1), Math.Clamp(pitch, .1, 4), wait, () => t.TrySetResult(true));
        return new SceneSound(_view, id, id < 0 ? Task.CompletedTask : t.Task);
    }

    /// <summary>Plays a movement of the file; done when it ends.</summary>
    public Task Play(string movement) => Wait(done => { if (!_view.Play(movement, done)) throw new ArgumentException($"The scene {Name} has no movement \"{movement}\"."); });

    /// <summary>Brings what a movement moves to how the movement has it, from wherever it is now: a hand that closes, a
    /// face that changes. Done when it is there. A newer pose of the same things takes over.</summary>
    /// <param name="at">Where in the movement: 1 its end, 0 its start.</param>
    public Task Pose(string movement, double seconds = 0, double at = 1) => Wait(done => { if (!_view.Pose(movement, seconds, at, done)) throw new ArgumentException($"The scene {Name} has no movement \"{movement}\"."); });

    /// <summary>Waits, for as long as the scene is open.</summary>
    public Task Wait(double seconds) => Wait(done => _view.After(seconds, done));

    /// <summary>Asks the player to choose; the answer is the option's number (0 first). Nothing else can be clicked
    /// meanwhile. One question at a time: a new one takes the place of the last, which then gets no answer.</summary>
    public Task<int> Ask(string question, params string[] options)
    {
        if (options == null || options.Length == 0) throw new ArgumentException("Ask needs at least one option.");
        var t = new TaskCompletionSource<int>(); if (IsOpen) _view.Ask(question ?? "", options, i => t.TrySetResult(i)); return t.Task;
    }

    /// <summary>A button at the right of the screen, under the ones already there.</summary>
    public SceneButton Button(string text, Action pressed)
    {
        var b = new SceneButton(this, text, pressed, KitCore.OwnerOf(pressed, Assembly.GetCallingAssembly())); _buttons.Add(b); Changed(); return b;
    }
    internal void Changed() { if (IsOpen) _view.Buttons(_buttons); }
    internal void Drop(SceneButton b) { _buttons.Remove(b); Changed(); }

    /// <summary>A flat disc that shines by itself, lying in the scene: to mark a place.</summary>
    /// <param name="colour">"#rrggbb", or "#rrggbbaa" to see through it.</param>
    /// <param name="hole">How much of it is missing in the middle, 0 to 1: a ring.</param>
    public SceneObject Disc(Spot at, double radius, string colour, double hole = 0) => IsOpen ? Object(_view.Disc(at, radius, colour, Math.Clamp(hole, 0, .99)), "") : new SceneObject(this, _view, -1, "");

    /// <summary>Ends the scene. The word goes into the scene's result variable, and the conversation goes on.</summary>
    public void End(string result) { if (IsOpen) _view.End(result ?? ""); }

    /// <summary>What never comes when the scene goes away first: the code after the await just doesn't run.</summary>
    internal Task Wait(Action<Action> start) { var t = new TaskCompletionSource<bool>(); if (IsOpen) start(() => t.TrySetResult(true)); return t.Task; }
    internal void FireClicked(int id, string name, Spot at) { var c = new SceneClick(Object(id, name), at); _clicked.Fire(h => h(c)); }
    /// <summary>Its code broke in a way it can't go on from: the scene closes, and the conversation goes on without it.</summary>
    internal void Fail(Exception e) => Failed ??= e;
    internal Exception Failed;
    internal void Leave() { if (_gone) return; _gone = true; try { _closed.Cancel(); } catch (AggregateException e) { KitCore.RuntimeError?.Invoke("Scene3D.Closed: " + e); } }
}

/// <summary>An object of a scene.</summary>
public sealed class SceneObject
{
    readonly Scene3D _scene; readonly ISceneView _view; readonly int _id;
    bool _clickable, _bright, _brightens = true; string _label;
    internal SceneObject(Scene3D scene, ISceneView view, int id, string name) { _scene = scene; _view = view; _id = id; Name = name; }
    bool Here => _id >= 0 && _scene.IsOpen;

    /// <summary>Its name in the file (or the one <see cref="Copy"/> gave it).</summary>
    public string Name { get; }
    /// <summary>Where it is: its origin, in the scene.</summary>
    public Spot Place { get => Here ? _view.Place(_id) : default; set { if (Here) _view.Put(_id, value); } }
    /// <summary>Turns it around the upright axis, in degrees, from how the file has it (seen from above, positive is
    /// counterclockwise, as in Blender).</summary>
    public double Turn { get => Here ? _view.Turned(_id) : 0; set { if (Here) _view.Turn(_id, value); } }
    /// <summary>Shown or hidden, with everything that belongs to it.</summary>
    public bool Visible { get => Here && _view.Shown(_id); set { if (Here) _view.Show(_id, value); } }
    /// <summary>Whether the player can click it.</summary>
    public bool Clickable { get => _clickable; set { _clickable = value; if (Here) _view.Clickable(_id, value, _label); } }
    /// <summary>What it says while the pointer is on it.</summary>
    public string Label { get => _label; set { _label = value; if (Here) _view.Clickable(_id, _clickable, value); } }
    /// <summary>Whether it gets brighter under the pointer when it can be clicked (it does, unless you say false: for a
    /// large thing whose clicks matter by where they land).</summary>
    public bool Brightens { get => _brightens; set { _brightens = value; if (Here) _view.Brightens(_id, value); } }
    /// <summary>Brighter, as under the pointer.</summary>
    public bool Bright { get => _bright; set { _bright = value; if (Here) _view.Bright(_id, value); } }

    /// <summary>Moves it there; done when it arrives. A new move takes over from one still going, whose await ends too.</summary>
    /// <param name="lift">How high it is raised on the way.</param>
    public Task MoveTo(Spot place, double seconds, double lift = 0) => Here ? _scene.Wait(done => _view.Move(_id, place, seconds, lift, done)) : new TaskCompletionSource<bool>().Task;

    /// <summary>For what a hand holds things with (an object that belongs to the hand, at the end of two bones: shoulder,
    /// elbow, wrist): brings it there by bending the arm. Where that is too far, the shoulder comes along. From then on it
    /// stays there, however the hand closes or turns, and whoever the arm belongs to can be moved and turned (Place, Turn). A new reach takes over from one still going, whose await ends too.</summary>
    /// <param name="lift">How high it goes on the way: up first, then over, then down.</param>
    /// <param name="turn">How the hand is turned around the upright axis, in degrees from how it was made (and its owner turned); left out, it
    /// points partly the way the arm does.</param>
    public Task Reach(Spot place, double seconds, double lift = 0, double? turn = null) => Reach(place, seconds, lift, turn, 0);
    /// <summary>The same along a way of your own, for what isn't straight: a wave, a stir, a handshake. It is asked for at every
    /// moment. When a new reach takes over, also before the end, the hand goes on from the speed it had.</summary>
    /// <param name="way">Where it is and how it is turned so many seconds after it began.</param>
    /// <param name="joins">In how many seconds it goes over from where the hand is now to that way.</param>
    public Task Reach(Func<double, Held> way, double seconds, double joins = 0) => Here ? _scene.Wait(done => _view.Reach(_id, way, seconds, joins, done)) : new TaskCompletionSource<bool>().Task;
    /// <param name="aside">Added to how it would be turned.</param>
    internal Task Reach(Spot place, double seconds, double lift, double? turn, double aside) => Here ? _scene.Wait(done => _view.Reach(_id, place, seconds, lift, turn, aside, done)) : new TaskCompletionSource<bool>().Task;

    /// <summary>Goes along with another object from now on, as if held by it; null lets it go. Putting or moving it
    /// somewhere lets go too.</summary>
    /// <param name="upright">It stays turned as it is, and only its place follows.</param>
    public void Follow(SceneObject other, bool upright = false) { if (Here) _view.Follow(_id, other == null ? -1 : other._id, upright); }

    /// <summary>How far it reaches above its own origin, in metres.</summary>
    public double Height => Here ? _view.Height(_id) : 0;

    /// <summary>Another one like it, with all its parts, in the same place. What bones move can't be copied.</summary>
    public SceneObject Copy(string name) => Here ? _scene.Object(_view.Copy(_id, name ?? Name), name ?? Name) : new SceneObject(_scene, _view, -1, name);

    /// <summary>Takes it out of the scene for good.</summary>
    public void Remove() { if (Here) _view.Remove(_id); }
}

/// <summary>
/// A hand that picks things up and puts them down, one after another. In the 3D file it is an arm on bones (shoulder,
/// elbow, wrist) with an object at the hand where it holds things, and a movement for each way the fingers can be.
/// <code>
/// var hand = new Hand(scene, "grip") { Open = "hand open", Closed = "hand closed", Resting = "hand resting", Rest = new Spot(0.4, -0.5, 0.8) };
/// await hand.Take(scene["key"]);
/// await hand.Put(new Spot(0.1, 0, 0.75));
/// hand.Back();
/// </code>
/// </summary>
public sealed class Hand
{
    readonly Scene3D _scene; readonly SceneObject _grip;
    /// <summary>A hand; <paramref name="grip"/> is the object of the file where it holds things.</summary>
    public Hand(Scene3D scene, string grip) { _scene = scene ?? throw new ArgumentNullException(nameof(scene)); _grip = scene[grip]; }

    /// <summary>The movements that open the fingers, close them, and let them lie ("" for none).</summary>
    public string Open = "", Closed = "", Resting = "";
    /// <summary>For taking one thing while it holds another (<see cref="Exchange"/>): the object where the other fingers hold
    /// it, the movement that closes them (from ready, 0, to closed, 1), the one that opens only the first fingers, and, if the
    /// file has it, the one that turns the second object away into the palm.</summary>
    public string Second = "", SecondClosed = "", FirstOpen = "", Tucks = "";
    /// <summary>Whether the file has what <see cref="Exchange"/> needs.</summary>
    public bool CanExchange => Second != "" && SecondClosed != "" && FirstOpen != "";
    /// <summary>Where it waits.</summary>
    public Spot Rest;
    /// <summary>How the hand is turned at rest, in degrees from how it was made; null: as the arm points.</summary>
    public double? RestTurn;
    /// <summary>How quick it is: 2 is twice as fast.</summary>
    public double Speed = 1;
    /// <summary>How far the fingers close on a thing, for a <see cref="Closed"/> that is a movement from open (0) to closed (1):
    /// less for what is wide. Null: all the way.</summary>
    public Func<SceneObject, double> Closes;
    /// <summary>What keeps it alive while it rests: movements of single parts, a finger each, from how it lies (0) to as far as
    /// it stirs (1). Each goes a little way along its movement and back, at its own pace, and the whole hand breathes and
    /// shifts a little. None: it lies still.</summary>
    public IReadOnlyList<string> Stirs = Array.Empty<string>();
    /// <summary>What it holds, or null.</summary>
    public SceneObject Holds { get; private set; }
    /// <summary>The object it holds things with, for reaches of your own.</summary>
    public SceneObject Grip => _grip;

    /// <summary>It takes a thing, puts it down, or shifts it where it stands: for the sound of it. Told as much earlier as
    /// a sound needs to be heard (<see cref="Scene3D.SoundTakes"/>), so a sound you start at once comes right when it happens.
    /// The place is where the thing is when it happens.</summary>
    public event Action<SceneObject, HandDid, Spot> Did;
    /// <summary>Tells it, for what happens in so many seconds.</summary>
    async void Tell(SceneObject thing, HandDid did, Spot place, double inSeconds) { double early = inSeconds - _scene.SoundTakes; if (early > .004) await _scene.Wait(early); Did?.Invoke(thing, did, place); }

    double Time(Spot to, double least) => Math.Clamp(.24 + _grip.Place.To(to) * 1.15, least, .85) / Speed;
    void Fingers(string how, double seconds, double far = 1) { if (how != "") _ = _scene.Pose(how, seconds / Speed, far); }
    void Close(SceneObject on, double seconds) => Fingers(Closed, seconds, Closes?.Invoke(on) ?? 1);

    /// <summary>Goes to its place of rest, at once when <paramref name="now"/> says so. It can be sent elsewhere meanwhile.</summary>
    /// <param name="lift">How high it goes on the way: over what stands about.</param>
    public void Back(bool now = false, double lift = .03)
    {
        int mine = ++_doing; if (now) { Fingers(Resting, 0); _ = _grip.Reach(Rest, 0, 0, RestTurn); Stir(mine); return; }
        double time = Time(Rest, .5) + lift; _ = _grip.Reach(Rest, time, lift, RestTurn); Lie();
        // The fingers spread only once they are clear of what they let go of.
        async void Lie() { await _scene.Wait(time * .5); if (_doing != mine) return; Fingers(Resting, time * .5 * Speed); await _scene.Wait(time * .5 + .1); if (_doing == mine) Stir(mine); }
    }
    int _doing; static readonly Random _any = new();

    /// <summary>Stops stirring, for movements of your own; <see cref="Back"/> lets it live again.</summary>
    public void Still() => _doing++;

    void Stir(int mine)
    {
        if (Stirs.Count == 0) return; double Any(double from, double to) => from + _any.NextDouble() * (to - from);
        foreach (var part in Stirs) Part(part); Whole();
        // Mostly a little, the tip still where it lies; now and then a finger lifts.
        async void Part(string part)
        {
            await _scene.Wait(Any(0, 2));
            while (_doing == mine && _scene.IsOpen)
            {
                double k = _any.NextDouble(), to = k < .62 ? Any(0, .3) : k < .88 ? Any(.3, .6) : Any(.65, 1), time = to > .62 ? Any(.22, .4) : Any(.5, 1.5); _ = _scene.Pose(part, time, to); await _scene.Wait(time + (to > .62 ? Any(0, .15) : Any(.1, 1.6)));
            }
        }
        async void Whole()
        {
            double x = 0, y = 0, turn = 0, settles = Any(6, 14); bool up = false; await _scene.Wait(Any(.1, .6));
            while (_doing == mine && _scene.IsOpen)
            {
                double time = Any(1.5, 2.2); if ((settles -= time) < 0) { settles = Any(9, 22); x = Any(-.010, .010); y = Any(-.008, .008); turn = Any(-5, 5); time = Any(.5, .9); }
                up = !up; _ = _grip.Reach(Rest + new Spot(x + Any(-.0012, .0012), y + Any(-.0012, .0012), up ? Any(.0008, .0018) : 0), time, 0, RestTurn, turn + Any(-.6, .6)); await _scene.Wait(time);
            }
        }
    }

    /// <summary>Reaches for a thing and closes on it.</summary>
    /// <param name="at">Where to hold it, from its origin; null: just under its top.</param>
    /// <param name="turn">See <see cref="SceneObject.Reach"/>.</param>
    /// <param name="lift">How high the hand goes on its way there, over what stands between.</param>
    public async Task Take(SceneObject thing, Spot? at = null, double? turn = null, double lift = .045)
    {
        _doing++; var to = thing.Place + (at ?? new Spot(0, 0, Math.Max(thing.Height - .008, thing.Height * .5))); double time = Time(to, .34);
        time += Math.Max(0, lift - .045); Fingers(Open, .25); Tell(thing, HandDid.Took, thing.Place, time + .07 / Speed); await _grip.Reach(to, time, lift, turn); Close(thing, .1); await _scene.Wait(.1 / Speed); thing.Follow(_grip, upright: true); Holds = thing;
    }

    /// <summary>Touches a thing where it stands and shifts it to a place close by, along the table, without picking it up.</summary>
    /// <param name="turned">How it is turned afterwards; null: as it was.</param>
    /// <param name="lift">How high the hand goes on its way there, over what stands between; from farther off it goes higher.</param>
    public async Task Nudge(SceneObject thing, Spot place, double? turned = null, double lift = .03)
    {
        _doing++; var to = thing.Place + new Spot(0, 0, Math.Max(thing.Height - .008, thing.Height * .5));
        double time = Math.Clamp(.16 + _grip.Place.To(to) * 1.1, .2, .7) / Speed; Fingers(Open, .2); Tell(thing, HandDid.Shifted, place, time + .1 / Speed); await _grip.Reach(to, time, Math.Max(lift, _grip.Place.To(to) * .22)); Close(thing, .08); await _scene.Wait(.07 / Speed);
        const int steps = 4; double from = thing.Turn, by = Math.IEEERemainder((turned ?? from) - from, 360); var was = thing.Place; _ = _grip.Reach(_grip.Place + (place - was), .14 / Speed);
        for (int i = 1; i <= steps; i++) { thing.Place = was + new Spot((place.X - was.X) * i / steps, (place.Y - was.Y) * i / steps, (place.Z - was.Z) * i / steps); if (by != 0) thing.Turn = from + by * i / steps; await _scene.Wait(.14 / steps / Speed); }
        thing.Place = place; if (turned is { } t) thing.Turn = t; Fingers(Open, .08); await _scene.Wait(.05 / Speed);
    }

    /// <summary>Takes a thing with the other fingers and puts what it holds in its place, in one movement. Then it holds the
    /// thing it took, for you to <see cref="Put"/> somewhere.</summary>
    /// <param name="place">Where what it holds now goes (its origin).</param>
    /// <param name="lift">How high it goes on the way there.</param>
    public async Task Exchange(SceneObject taken, Spot place, double lift = .03)
    {
        if (Holds is not { } own || !CanExchange) return; _doing++; var second = _scene[Second]; double top = Math.Max(taken.Height - .008, taken.Height * .5), least = place.Z + _grip.Place.Z - own.Place.Z + .006;
        // The other fingers over its head, and what is held already beside it, just over the table.
        Spot Over() { var to = taken.Place + new Spot(0, 0, top) + (_grip.Place - second.Place); return new(to.X, to.Y, Math.Max(to.Z, least)); }
        Fingers(SecondClosed, .2, 0); var at = Over(); double time = Time(at, .3); Tell(taken, HandDid.Took, taken.Place, time + .05 / Speed); Tell(own, HandDid.Put, place, time + .36 / Speed); await _grip.Reach(at, time, lift); at = Over(); _ = _grip.Reach(at, .09 / Speed); Fingers(SecondClosed, .09);
        var up = second.Place + (at - _grip.Place) - (taken.Place + new Spot(0, 0, top)); _ = taken.MoveTo(taken.Place + up, .09 / Speed); await _scene.Wait(.1 / Speed);
        _turned = taken.Turn; _top = top; taken.Follow(second); if (Tucks != "") Fingers(Tucks, .16);
        await _grip.Reach(_grip.Place + (place - own.Place), .26 / Speed, .03); own.Place = place; Fingers(FirstOpen, .12); await _scene.Wait(.06 / Speed); Holds = taken; _second = true;
    }
    bool _second; double _turned, _top;   // how it was turned and how high it is held, before it was tucked away

    /// <summary>Puts what it holds there (its origin) and opens.</summary>
    /// <param name="lift">How high it is raised on the way.</param>
    public async Task Put(Spot place, double lift = .03, double? turn = null)
    {
        if (Holds is not { } thing) return; _doing++;
        if (_second)   // out of the palm again, over its place, and down
        {
            _second = false; var over = place + new Spot(0, 0, _top + .03) + (_grip.Place - _scene[Second].Place); double time = Time(over, .36); Tell(thing, HandDid.Put, place, time + .15 / Speed); _ = _grip.Reach(over, time, lift, turn);
            await _scene.Wait(time * .45); if (Tucks != "") Fingers(Tucks, time * .5 * Speed, 0); await _scene.Wait(time * .55); lift = 0;
            await _grip.Reach(_grip.Place + (place - thing.Place), .15 / Speed, 0, turn); thing.Place = place; thing.Turn = _turned; Holds = null; Fingers(Open, .12); await _scene.Wait(.07 / Speed); return;
        }
        var to = _grip.Place + (place - thing.Place);
        double takes = Time(to, .36); Tell(thing, HandDid.Put, place, takes); await _grip.Reach(to, takes, lift, turn); thing.Place = place; Holds = null; Fingers(Open, .12); await _scene.Wait(.07 / Speed);
    }
}

/// <summary>What a <see cref="Hand"/> did with a thing.</summary>
public enum HandDid { /** <summary>Closed on it.</summary> */ Took, /** <summary>Put it down.</summary> */ Put, /** <summary>Shifted it where it stands.</summary> */ Shifted }

/// <summary>A sound that plays in a scene.</summary>
public sealed class SceneSound
{
    readonly ISceneView _view; readonly int _id;
    internal SceneSound(ISceneView view, int id, Task done) { _view = view; _id = id; Done = done; }
    /// <summary>Done when it has played, or was stopped; at once when there is no such sound.</summary>
    public Task Done { get; }
    /// <summary>Whether it still plays.</summary>
    public bool Playing => !Done.IsCompleted;
    /// <summary>Ends it, softly.</summary>
    public void Stop() { if (Playing && _view.Open) _view.Hush(_id); }
}

/// <summary>A button of a scene.</summary>
public sealed class SceneButton
{
    readonly Scene3D _scene; readonly Action _pressed; readonly Owner _owner; string _text; bool _visible = true;
    internal SceneButton(Scene3D scene, string text, Action pressed, Owner owner) { _scene = scene; _text = text ?? ""; _pressed = pressed; _owner = owner; }
    /// <summary>What it says.</summary>
    public string Text { get => _text; set { if (_text == value) return; _text = value ?? ""; _scene.Changed(); } }
    /// <summary>Whether it is there.</summary>
    public bool Visible { get => _visible; set { if (_visible == value) return; _visible = value; _scene.Changed(); } }
    /// <summary>Takes it away for good.</summary>
    public void Remove() => _scene.Drop(this);
    internal void Press() => KitCore.Guard(_owner, $"the button \"{_text}\"", () => _pressed?.Invoke());
}

/// <summary>The scene on screen, as the runtime makes it.</summary>
internal interface ISceneView
{
    bool Open { get; }
    int Find(string name);
    Spot Place(int id);
    void Put(int id, Spot at);
    double Turned(int id);
    void Turn(int id, double degrees);
    bool Shown(int id);
    void Show(int id, bool on);
    void Clickable(int id, bool on, string label);
    void Bright(int id, bool on);
    void Brightens(int id, bool on);
    int Copy(int id, string name);
    int Disc(Spot at, double radius, string colour, double hole);
    void Remove(int id);
    void Move(int id, Spot to, double seconds, double lift, Action done);
    bool Play(string movement, Action done);
    bool Pose(string movement, double seconds, double at, Action done);
    void Reach(int id, Spot to, double seconds, double lift, double? turn, double aside, Action done);
    void Reach(int id, Func<double, Held> way, double seconds, double joins, Action done);
    void Follow(int id, int other, bool upright);
    double Height(int id);
    void After(double seconds, Action done);
    void Say(string text, string speaker);
    int Sound(string key, double volume, double pitch, double wait, Action done);
    double SoundTakes { get; }
    void Hush(int id);
    void Music(double volume, double seconds);
    void Ask(string question, string[] options, Action<int> answer);
    void Buttons(IReadOnlyList<SceneButton> buttons);
    void End(string result);
}
