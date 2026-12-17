using System.Collections.Concurrent;
using System.Threading.Tasks;
using HarmonyLib;
using Il2Cpp;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// Mod music and sounds in the game. The game loads every track and sound by name through two calls:
/// <c>AudioManager.LoadClip(trackName, function)</c> (PlayMusic, PlaySoundEffect, PlayCustomMapMusic …) and
/// <c>AssetLoader.LoadAudioClip(key)</c> (LoadClip's own loader, and the war map's music). A name that is a mod's
/// ("mod:&lt;mod&gt;/&lt;name&gt;", see <see cref="AudioKit"/>) gets the mod's clip; anything else goes on to the game.
/// <para>The game's Unity build can't decode a sound file at run time, so the kit does (NVorbis for Ogg, its own WAV
/// reader). A clip is made the first time it is asked for, as long as the whole track, with its first seconds filled
/// at once; the rest is decoded in the background and put into the clip a little each frame, well ahead of where it
/// plays. Nothing waits for a long track. Each clip is kept for the session.</para>
/// </summary>
static class AudioBridge
{
    /// <summary>Seconds decoded before the clip is given to the game; the rest follows in the background.</summary>
    const int FirstSeconds = 3;
    /// <summary>Seconds in each piece the background decoder hands over.</summary>
    const int ChunkSeconds = 2;
    /// <summary>Main-thread time each frame may spend putting decoded pieces into clips.</summary>
    const double BudgetMs = 3;

    sealed class Fill
    {
        public string Key; public AudioClip Clip; public AudioKit.IPcm Pcm;
        public int Channels, Rate; public long Frames;
        public readonly ConcurrentQueue<(int at, float[] data)> Ready = new();
        public Task Job; public long Filled; public System.Diagnostics.Stopwatch Watch;
    }
    static readonly Dictionary<string, AudioClip> _clips = new(StringComparer.Ordinal);
    static readonly List<Fill> _filling = new();
    static readonly HashSet<string> _missing = new(StringComparer.Ordinal);
    static readonly HashSet<string> _asked = new(StringComparer.Ordinal);

    /// <summary>The game asked for an audio file by this name or path: the mod clip for it, or null when it names no
    /// mod audio (then the game loads its own). <paramref name="found"/> says whether it named mod audio at all.</summary>
    public static AudioClip ForGame(string nameOrPath, out bool modName)
    {
        var key = AudioKit.KeyIn(nameOrPath);
        modName = key != null;
        if (key == null) return null;
        if (_asked.Add(nameOrPath)) Plugin.Log.Msg($"Audio: the game asks for {nameOrPath}");
        return Clip(key);
    }

    /// <summary>The clip of a mod track or sound, or null (reported once) when no loaded mod has it.</summary>
    public static AudioClip Clip(string key)
    {
        if (_clips.TryGetValue(key, out var have) && have != null) return have;
        var file = AudioKit.Resolve(Kit.Audio, key, out var used);
        if (file == null)
        {
            if (_missing.Add(key))
            {
                Plugin.Log.Warning($"Audio: no loaded mod has {key} (StoryMods/<mod>/audio/<name>.ogg or .wav); it stays silent.");
                Playtest.Cue($"Mod audio {key}: no loaded mod has it (silent)");
            }
            return null;
        }
        if (used != key)
        {
            // "<track>_Loop" of a track that has no loop part: the track loops whole
            var whole = Clip(used);
            if (whole != null) { _clips[key] = whole; Plugin.Log.Msg($"Audio: {key} is not in the mod, so {used} loops whole."); }
            return whole;
        }
        AudioKit.IPcm pcm = null;
        try
        {
            var watch = System.Diagnostics.Stopwatch.StartNew();
            pcm = AudioKit.Open(file);
            long frames = pcm.Frames;
            if (frames <= 0 || frames > int.MaxValue / Math.Max(1, pcm.Channels)) throw new InvalidDataException($"its length ({frames} samples) can't be used");
            var clip = AudioClip.Create(key, (int)frames, pcm.Channels, pcm.Rate, false, null);
            clip.name = key;
            clip.hideFlags = HideFlags.DontUnloadUnusedAsset;
            var f = new Fill { Key = key, Clip = clip, Pcm = pcm, Channels = pcm.Channels, Rate = pcm.Rate, Frames = frames, Watch = watch };
            int first = (int)Math.Min(frames, (long)pcm.Rate * FirstSeconds);
            var start = Read(pcm, first);
            if (start.Length > 0) clip.SetData(start, 0);
            f.Filled = start.Length / f.Channels;
            _clips[key] = clip;
            double secs = (double)frames / pcm.Rate;
            Plugin.Log.Msg($"Audio: {key} given to the game ({secs:0.0} s, {pcm.Channels} channel(s), {pcm.Rate} Hz; first {(double)f.Filled / pcm.Rate:0.#} s decoded in {watch.ElapsedMilliseconds} ms).");
            Playtest.Cue($"Mod audio {key}: {secs:0.0} s, {pcm.Channels} channel(s), {pcm.Rate} Hz");
            if (f.Filled < frames && start.Length > 0)
            {
                long from = f.Filled;
                f.Job = Task.Run(() => Decode(f, from));
                _filling.Add(f);
            }
            else { pcm.Dispose(); Plugin.Log.Msg($"Audio: {key} decoded whole."); }
            return clip;
        }
        catch (Exception e)
        {
            pcm?.Dispose();
            if (_missing.Add(key)) Plugin.Log.Warning($"Audio: {key} ({file}) could not be played: {e.Message}");
            return null;
        }
    }

    /// <summary>Reads up to <paramref name="frames"/> frames; the array holds only what was read.</summary>
    static float[] Read(AudioKit.IPcm pcm, int frames)
    {
        var buf = new float[frames * pcm.Channels];
        int got = 0;
        while (got < buf.Length) { int n = pcm.Read(buf, got, buf.Length - got); if (n <= 0) break; got += n; }
        got -= got % pcm.Channels;
        if (got < buf.Length) Array.Resize(ref buf, got);
        return buf;
    }

    /// <summary>The background part: the rest of the track, in pieces for the main thread to put in.</summary>
    static void Decode(Fill f, long from)
    {
        long at = from;
        int chunk = f.Rate * ChunkSeconds;
        while (at < f.Frames)
        {
            var b = Read(f.Pcm, (int)Math.Min(chunk, f.Frames - at));
            if (b.Length == 0) break;
            f.Ready.Enqueue(((int)at, b));
            at += b.Length / f.Channels;
        }
    }

    /// <summary>Each frame: decoded pieces into their clips, within a small time budget.</summary>
    public static void Update()
    {
        if (_filling.Count == 0) return;
        var sw = System.Diagnostics.Stopwatch.StartNew();
        for (int i = _filling.Count - 1; i >= 0; i--)
        {
            var f = _filling[i];
            try
            {
                if (f.Clip == null) { Finish(f, "its clip is gone"); _filling.RemoveAt(i); continue; }
                while (sw.Elapsed.TotalMilliseconds < BudgetMs && f.Ready.TryDequeue(out var piece))
                {
                    f.Clip.SetData(piece.data, piece.at);
                    f.Filled = piece.at + piece.data.Length / f.Channels;
                }
                if (f.Job.IsCompleted && f.Ready.IsEmpty)
                {
                    Finish(f, f.Job.IsFaulted ? f.Job.Exception?.GetBaseException().Message : null);
                    _filling.RemoveAt(i);
                }
            }
            catch (Exception e) { Finish(f, e.Message); _filling.RemoveAt(i); }
        }
    }

    static void Finish(Fill f, string problem)
    {
        try { f.Pcm.Dispose(); } catch { }
        double secs = (double)f.Filled / f.Rate;
        if (problem != null) { Plugin.Log.Warning($"Audio: {f.Key}: decoding stopped at {secs:0.0} s: {problem}; the rest is silent."); return; }
        // the clip's last second as the game has it: sound there means the background decoding reached the end
        string tail = "";
        try
        {
            int n = (int)Math.Min(f.Frames, f.Rate);
            var probe = new Il2CppStructArray<float>(n * f.Channels);
            if (f.Clip.GetData(probe, (int)(f.Frames - n)))
            {
                float peak = 0;
                for (int i = 0; i < probe.Length; i++) peak = Math.Max(peak, Math.Abs(probe[i]));
                tail = $"; its last second peaks at {peak:0.00}";
            }
        }
        catch { }
        Plugin.Log.Msg($"Audio: {f.Key} decoded whole in the background ({secs:0.0} of {(double)f.Frames / f.Rate:0.0} s, {f.Watch.ElapsedMilliseconds} ms after it was asked for{tail}).");
    }
}

/// <summary>Track and sound names the scenes play (PlayMusic, PlaySoundEffect, PlayCustomMapMusic …): a mod's is the
/// mod's clip.</summary>
[HarmonyPatch(typeof(AudioManager), nameof(AudioManager.LoadClip))]
static class ModAudioOnLoadClip
{
    static bool Prefix(string trackName, ref AudioClip __result)
    {
        try
        {
            var clip = AudioBridge.ForGame(trackName, out var mod);
            if (!mod) return true;
            __result = clip;
            return false;
        }
        catch (Exception e) { Plugin.Log.Error("Audio: " + e.Message); return true; }
    }
}

/// <summary>Audio the game loads by path (LoadClip's loader, and the war map's music, "Music/R_Traitor.ogg"): a path
/// naming a mod's track is the mod's clip.</summary>
[HarmonyPatch(typeof(AssetLoader), nameof(AssetLoader.LoadAudioClip))]
static class ModAudioOnLoadAudioClip
{
    static bool Prefix(string key, ref AudioClip __result)
    {
        try
        {
            var clip = AudioBridge.ForGame(key, out var mod);
            if (!mod) return true;
            __result = clip;
            return false;
        }
        catch (Exception e) { Plugin.Log.Error("Audio: " + e.Message); return true; }
    }
}
