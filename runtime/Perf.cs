using System.Diagnostics;

namespace ModKit.Runtime;

/// <summary>
/// Frame timing for playtests ("perf": true in the playtest flag): every frame's length, and how much of it the
/// kit's own hooks took, by name, go to StoryMods/playtest/perf.csv; <see cref="Mark"/> notes a moment (a map switch,
/// a war phase set up) so the hitch after it can be told apart. Off in normal play: a scope then costs one bool check.
/// </summary>
static class Perf
{
    public static bool On;
    static StreamWriter _w;
    static long _last, _t0;
    static int _frame;
    static double _kit;
    static readonly Dictionary<string, double> _scopes = new(StringComparer.Ordinal);
    static readonly List<string> _marks = new();
    static readonly double TickMs = 1000.0 / Stopwatch.Frequency;

    public static void Start(string dir)
    {
        _w = new StreamWriter(Path.Combine(dir, "perf.csv")) { AutoFlush = false };
        _w.WriteLine("frame,t_s,dt_ms,kit_ms,marks,scopes");
        _t0 = _last = Stopwatch.GetTimestamp();
        On = true;
    }

    public readonly struct Scope : IDisposable
    {
        readonly string _name; readonly long _at;
        public Scope(string name) { _name = name; _at = Stopwatch.GetTimestamp(); }
        public void Dispose()
        {
            if (_name == null) return;
            var ms = (Stopwatch.GetTimestamp() - _at) * TickMs;
            _scopes[_name] = _scopes.GetValueOrDefault(_name) + ms;
            // nested scopes ("a/b" inside "a") are counted once in the frame's kit total
            if (_name.IndexOf('/') < 0) _kit += ms;
        }
    }

    /// <summary>Times the kit's work under this name (a top-level name, or "outer/inner" for a part of one).</summary>
    public static Scope Time(string name) => On ? new Scope(name) : default;

    public static void Mark(string what)
    {
        if (!On) return;
        _marks.Add(what.Replace(',', ';'));
        if (what == "deployment panel" && _traceFrames <= 0) _traceFrames = 600;
    }

    /// <summary>Playtest: what to note every 15 frames for 10 s after the deployment panel first shows (the camera).</summary>
    public static Func<string> Trace;
    static int _traceFrames;

    /// <summary>Called once a frame (the loader's update).</summary>
    public static void Frame()
    {
        if (!On || _w == null) return;
        var now = Stopwatch.GetTimestamp();
        var dt = (now - _last) * TickMs;
        _last = now;
        _frame++;
        if (_traceFrames > 0 && _traceFrames-- % 15 == 0 && Trace != null) try { _marks.Add(Trace().Replace(',', ';')); } catch { }
        var scopes = _scopes.Count == 0 ? "" : string.Join(" ", _scopes.Where(kv => kv.Value >= 0.05).OrderByDescending(kv => kv.Value).Select(kv => $"{kv.Key}={kv.Value:0.0}"));
        _w.WriteLine(FormattableString.Invariant($"{_frame},{(now - _t0) * TickMs / 1000:0.000},{dt:0.0},{_kit:0.0},{string.Join(" | ", _marks)},{scopes}"));
        if (_frame % 60 == 0 || _marks.Count > 0) _w.Flush();
        _scopes.Clear(); _marks.Clear(); _kit = 0;
    }

    public static void Stop() { try { _w?.Flush(); _w?.Dispose(); } catch { } _w = null; On = false; }
}
