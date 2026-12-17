using System.Text.RegularExpressions;

namespace ModKit.Runtime;

/// <summary>
/// A mod's music and sounds: StoryMods/&lt;mod&gt;/audio/&lt;name&gt;.ogg (Ogg Vorbis) or .wav (PCM), used wherever the game
/// takes a track or sound name as "mod:&lt;mod id&gt;/&lt;name&gt;": PlayMusic("mod:my-mod/theme", "mod:my-mod/theme_Loop"),
/// PlaySoundEffect("mod:my-mod/bell"), PlayCustomMapMusic, and a war operation's map music.
/// <para>Music plays the way the game's own does: an intro once, then its loop over and over. A track's loop part is
/// the file named like it with "_Loop" (theme.ogg and theme_Loop.ogg); a track without one loops whole (asking for
/// "theme_Loop" gives "theme").</para>
/// Checked when the mod loads (a file the decoder can read, not too long); the runtime decodes each the first time the
/// game asks for it (AudioBridge). This part knows no Unity, so the self-test checks it.
/// </summary>
public static class AudioKit
{
    public const string Folder = "audio";
    public const string LoopSuffix = "_Loop";
    public static readonly string[] Extensions = { ".ogg", ".wav" };
    /// <summary>The largest file: 64 MB (about an hour of Ogg music, or six minutes of CD-quality WAV).</summary>
    public const long MaxBytes = 64L << 20;
    /// <summary>The longest track: 20 minutes. A clip is kept decoded in memory (about 10 MB a minute in stereo).</summary>
    public const double MaxSeconds = 20 * 60;

    public static bool IsAudioFile(string file) => Extensions.Any(e => file.EndsWith(e, StringComparison.OrdinalIgnoreCase));
    public static bool NameOk(string name) => ImageKit.NameOk(name);
    public static string Key(string modId, string name) => ImageKit.Key(modId, name);

    /// <summary>The mod key in a name or asset path the game made from it ("mod:x/theme", "Music/mod:x/theme.ogg",
    /// "Assets/Addressable Assets/Audio/mod:x/theme.ogg"), without its extension; null when it names no mod audio.</summary>
    public static string KeyIn(string path)
    {
        if (string.IsNullOrEmpty(path)) return null;
        int i = path.IndexOf(ImageKit.Prefix, StringComparison.Ordinal);
        if (i < 0) return null;
        var k = path.Substring(i);
        foreach (var e in Extensions) if (k.EndsWith(e, StringComparison.OrdinalIgnoreCase)) { k = k.Substring(0, k.Length - e.Length); break; }
        return k;
    }

    /// <summary>The file of a mod track: its own, or for "&lt;name&gt;_Loop" that a mod lacks, the track itself (it loops
    /// whole). Null when no loaded mod has it.</summary>
    public static string Resolve(IReadOnlyDictionary<string, string> files, string key, out string used)
    {
        used = key;
        if (key == null) return null;
        if (files.TryGetValue(key, out var f)) return f;
        if (key.EndsWith(LoopSuffix, StringComparison.Ordinal) && files.TryGetValue(key.Substring(0, key.Length - LoopSuffix.Length), out f))
        { used = key.Substring(0, key.Length - LoopSuffix.Length); return f; }
        return null;
    }

    /// <summary>Decoded sound: interleaved float samples, read in order.</summary>
    public interface IPcm : IDisposable
    {
        int Channels { get; }
        int Rate { get; }
        /// <summary>Samples per channel in the whole file.</summary>
        long Frames { get; }
        /// <summary>Reads up to <paramref name="count"/> floats (a whole number of frames); 0 at the end.</summary>
        int Read(float[] buffer, int offset, int count);
    }

    /// <summary>Opens a mod's audio file for decoding (by its extension).</summary>
    public static IPcm Open(string path)
    {
        var s = File.OpenRead(path);
        try { return path.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) ? new Wav(s) : new Ogg(s); }
        catch { s.Dispose(); throw; }
    }

    /// <summary>What a file holds, or why it can't be used. Reads only its headers.</summary>
    public static (int channels, int rate, double seconds, string problem) Check(string path)
    {
        try
        {
            var len = new FileInfo(path).Length;
            if (len > MaxBytes) return (0, 0, 0, $"is {len >> 20} MB; a sound file may be at most {MaxBytes >> 20} MB");
            using var p = Open(path);
            if (p.Channels < 1 || p.Channels > 2) return (p.Channels, p.Rate, 0, $"has {p.Channels} channels; use mono or stereo");
            if (p.Rate < 8000 || p.Rate > 192000) return (p.Channels, p.Rate, 0, $"has a sample rate of {p.Rate} Hz; use 44100 or 48000");
            if (p.Frames <= 0) return (p.Channels, p.Rate, 0, "has no sound in it");
            double secs = (double)p.Frames / p.Rate;
            if (secs > MaxSeconds) return (p.Channels, p.Rate, secs, $"is {secs / 60:0} minutes long; a track may be at most {MaxSeconds / 60:0}");
            return (p.Channels, p.Rate, secs, null);
        }
        catch (Exception e) { return (0, 0, 0, $"can't be read as {(path.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) ? "a WAV (PCM) file" : "an Ogg Vorbis file")}: {e.Message}"); }
    }

    // The calls that take a track or sound name, and the war settings' map music; the names they give that are a mod's.
    static readonly Regex Calls = new(@"\b(PlayMusic|PlaySoundEffect|PlayCustomMapMusic|PlayCustomMapAmbience)\s*\(([^)]*)\)", RegexOptions.Compiled);
    static readonly Regex WarMusic = new(@"""music(?:Intro|Loop)""\s*:\s*""([^""]*)""", RegexOptions.Compiled);
    static readonly Regex ModName = new(@"mod:[^/""\\\s,()]+/[A-Za-z0-9_-]+", RegexOptions.Compiled);

    /// <summary>The mod tracks and sounds a mod file's text plays (its Lua, written in JSON strings, and a war operation's
    /// music), each once.</summary>
    public static List<string> PlayedIn(string text)
    {
        var found = new List<string>();
        if (string.IsNullOrEmpty(text) || text.IndexOf(ImageKit.Prefix, StringComparison.Ordinal) < 0) return found;
        void Add(string s) { foreach (Match m in ModName.Matches(s)) { var k = KeyIn(m.Value); if (!found.Contains(k)) found.Add(k); } }
        foreach (Match m in Calls.Matches(text)) Add(m.Groups[2].Value);
        foreach (Match m in WarMusic.Matches(text)) Add(m.Groups[1].Value);
        return found;
    }

    sealed class Ogg : IPcm
    {
        readonly NVorbis.VorbisReader _r;
        public Ogg(Stream s) { _r = new NVorbis.VorbisReader(s, true); }
        public int Channels => _r.Channels;
        public int Rate => _r.SampleRate;
        public long Frames => _r.TotalSamples;
        public int Read(float[] buffer, int offset, int count) => _r.ReadSamples(buffer, offset, count);
        public void Dispose() => _r.Dispose();
    }

    /// <summary>A RIFF WAVE file: PCM of 8, 16, 24 or 32 bits, or 32-bit float.</summary>
    sealed class Wav : IPcm
    {
        readonly Stream _s;
        readonly int _bits; readonly bool _float;
        long _left;   // bytes of samples still to read
        byte[] _raw = Array.Empty<byte>();
        public int Channels { get; }
        public int Rate { get; }
        public long Frames { get; }

        public Wav(Stream s)
        {
            _s = s;
            var h = new BinaryReader(s, System.Text.Encoding.ASCII, true);
            if (new string(h.ReadChars(4)) != "RIFF") throw new InvalidDataException("no RIFF header");
            h.ReadUInt32();
            if (new string(h.ReadChars(4)) != "WAVE") throw new InvalidDataException("not a WAVE file");
            bool fmt = false;
            while (s.Position + 8 <= s.Length)
            {
                var id = new string(h.ReadChars(4));
                long size = h.ReadUInt32();
                if (id == "fmt ")
                {
                    long start = s.Position;
                    int tag = h.ReadUInt16(); Channels = h.ReadUInt16(); Rate = (int)h.ReadUInt32(); h.ReadUInt32(); h.ReadUInt16(); _bits = h.ReadUInt16();
                    // WAVE_FORMAT_EXTENSIBLE: the real format is the first two bytes of its sub-format GUID
                    if (tag == 0xFFFE && size >= 40) { h.ReadUInt16(); h.ReadUInt16(); h.ReadUInt32(); tag = h.ReadUInt16(); }
                    s.Position = start + size + (size % 2);
                    _float = tag == 3;
                    if (tag != 1 && tag != 3) throw new InvalidDataException($"compressed WAV (format {tag}); save it as PCM");
                    if (_float ? _bits != 32 : _bits is not (8 or 16 or 24 or 32)) throw new InvalidDataException($"{_bits}-bit samples");
                    fmt = true;
                }
                else if (id == "data")
                {
                    if (!fmt) throw new InvalidDataException("the sound comes before its format");
                    long bytes = Math.Min(size, s.Length - s.Position);
                    _left = bytes - bytes % (Channels * (_bits / 8));
                    Frames = _left / (Channels * (_bits / 8));
                    return;
                }
                else s.Position += size + (size % 2);
            }
            throw new InvalidDataException("no sound data");
        }

        public int Read(float[] buffer, int offset, int count)
        {
            int bps = _bits / 8;
            count -= count % Channels;
            int want = (int)Math.Min((long)count * bps, _left);
            if (want <= 0) return 0;
            if (_raw.Length < want) _raw = new byte[want];
            int got = 0;
            while (got < want) { int n = _s.Read(_raw, got, want - got); if (n <= 0) break; got += n; }
            got -= got % (bps * Channels);
            _left -= got;
            int samples = got / bps;
            for (int i = 0, b = 0; i < samples; i++, b += bps)
                buffer[offset + i] = _float ? BitConverter.ToSingle(_raw, b)
                    : _bits == 8 ? (_raw[b] - 128) / 128f
                    : _bits == 16 ? (short)(_raw[b] | _raw[b + 1] << 8) / 32768f
                    : _bits == 24 ? ((_raw[b] << 8 | _raw[b + 1] << 16 | _raw[b + 2] << 24) >> 8) / 8388608f
                    : BitConverter.ToInt32(_raw, b) / 2147483648f;
            return samples;
        }

        public void Dispose() => _s.Dispose();
    }
}
