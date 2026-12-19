// Discord Rich Presence: what the player is doing in the story ("Reviewing the current economic situation of Sordland",
// "White Room", "Maroon Palace") as their Discord status. The game already works this out for Steam's rich presence, so
// SteamRichPresenceManager.SetRichPresence is patched and its text passed on.
//
// The original used the DiscordRPC library (DiscordRPC.dll and Newtonsoft.Json.dll). Discord's local protocol is small:
// a named pipe (discord-ipc-0..9) carrying frames of [opcode, length, JSON]; a handshake, then SET_ACTIVITY commands. So
// this port speaks it itself with .NET's own pipes and System.Text.Json, and the mod needs no library at all. All pipe
// work is on a background thread; the game's thread only hands over the latest text.
using System.Buffers.Binary;
using System.IO.Pipes;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading;
using HarmonyLib;
using Il2Cpp;

static class DiscordPresence
{
    // The original mod's application on Discord's developer portal (its "suzerain" picture is there).
    const string ClientId = "1516272806327881778";

    static readonly object _lock = new();
    static readonly AutoResetEvent _wake = new(false);
    static readonly long _sessionStart = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    static readonly JsonSerializerOptions _json = new() { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };
    static string _details, _state;
    static bool _dirty = true;
    static volatile bool _quitting;
    static NamedPipeClientStream _pipe;

    internal static void Start()
    {
        new Thread(Run) { IsBackground = true, Name = "unbound-discord" }.Start();
        // Closing the pipe clears the status at once (Discord would notice the game gone only later).
        Game.Quitting += () => { _quitting = true; Close(); };
    }

    /// <summary>From the game: its rich presence text, "what, where, where" joined with ", ".</summary>
    internal static void FromGame(string action)
    {
        var parts = (action ?? "").Split(", ", 3);
        string details = parts[0].Length > 0 ? parts[0] : null;
        string state = parts.Length > 1 ? string.Join(" • ", parts.Skip(1).Where(p => p.Length > 0)) : null;
        // Never blank, or Discord falls back to its own "Playing Suzerain" without the timer.
        if (string.IsNullOrEmpty(details) && string.IsNullOrEmpty(state)) details = "Playing Suzerain";
        lock (_lock) { _details = details; _state = string.IsNullOrEmpty(state) ? null : state; _dirty = true; }
        _wake.Set();
    }

    static void Run()
    {
        bool toldMissing = false;
        while (!_quitting)
        {
            try
            {
                if (_pipe == null || !_pipe.IsConnected)
                {
                    if (!Connect())
                    {
                        if (!toldMissing) { toldMissing = true; Unbound.Logger.Info("Discord Rich Presence: Discord isn't running (or not on this computer); looking again every 30 s."); }
                        Thread.Sleep(30000);
                        continue;
                    }
                    toldMissing = false;
                    lock (_lock) _dirty = true;
                }
                string details, state;
                bool send;
                lock (_lock) { send = _dirty; _dirty = false; details = _details ?? "Playing Suzerain"; state = _state; }
                if (send)
                {
                    var activity = new
                    {
                        details = Clamp(details),
                        state = Clamp(state),
                        timestamps = new { start = _sessionStart },
                        assets = new { large_image = "suzerain", large_text = "Suzerain" },
                    };
                    Write(1, new { cmd = "SET_ACTIVITY", args = new { pid = Environment.ProcessId, activity }, nonce = Guid.NewGuid().ToString() });
                }
                _wake.WaitOne(15000);
            }
            catch (Exception e)
            {
                if (_quitting) return;   // the game closed the pipe
                Unbound.Logger.Warn($"Discord Rich Presence: lost Discord ({e.Message}); looking again in 30 s.");
                Close();
                Thread.Sleep(30000);
            }
        }
    }

    static bool Connect()
    {
        for (int i = 0; i < 10; i++)
        {
            var pipe = new NamedPipeClientStream(".", "discord-ipc-" + i, PipeDirection.InOut, PipeOptions.None);
            try
            {
                pipe.Connect(200);
                _pipe = pipe;
                Write(0, new { v = 1, client_id = ClientId });
                var (op, ready) = Read();
                if (op != 1 || ready.GetProperty("evt").GetString() != "READY") throw new IOException($"no READY from discord-ipc-{i}");
                string user = ready.TryGetProperty("data", out var d) && d.TryGetProperty("user", out var u) && u.TryGetProperty("username", out var n) ? n.GetString() : "?";
                Unbound.Logger.Info($"Discord Rich Presence: connected to Discord as {user}.");
                new Thread(ReadLoop) { IsBackground = true, Name = "unbound-discord-read" }.Start(pipe);
                return true;
            }
            catch (Exception)
            {
                if (_pipe == pipe) _pipe = null;
                pipe.Dispose();
            }
        }
        return false;
    }

    // Discord answers every command; the answers are read (or its side of the pipe fills up), pings answered, and a
    // closed pipe noticed.
    static void ReadLoop(object state)
    {
        var pipe = (NamedPipeClientStream)state;
        try
        {
            while (pipe.IsConnected && _pipe == pipe)
            {
                var (op, body) = Read(pipe);
                if (op == 3) Write(4, body);                  // ping: pong
                else if (op == 2) break;                      // close
                else if (op == 1 && body.TryGetProperty("evt", out var evt) && evt.GetString() == "ERROR")
                    Unbound.Logger.Warn($"Discord Rich Presence: Discord says {body.GetProperty("data")}");
            }
        }
        catch (Exception) { }
        if (_pipe == pipe) { Close(); _wake.Set(); }
    }

    static void Write(int op, object payload)
    {
        var json = JsonSerializer.SerializeToUtf8Bytes(payload, _json);
        var frame = new byte[8 + json.Length];
        BinaryPrimitives.WriteInt32LittleEndian(frame, op);
        BinaryPrimitives.WriteInt32LittleEndian(frame.AsSpan(4), json.Length);
        json.CopyTo(frame, 8);
        var pipe = _pipe ?? throw new IOException("not connected");
        lock (pipe) { pipe.Write(frame, 0, frame.Length); pipe.Flush(); }
    }

    static (int op, JsonElement body) Read(NamedPipeClientStream pipe = null)
    {
        pipe ??= _pipe ?? throw new IOException("not connected");
        var header = new byte[8];
        ReadExactly(pipe, header);
        int op = BinaryPrimitives.ReadInt32LittleEndian(header), length = BinaryPrimitives.ReadInt32LittleEndian(header.AsSpan(4));
        if (length < 0 || length > 1 << 20) throw new IOException("a frame of " + length + " bytes");
        var body = new byte[length];
        ReadExactly(pipe, body);
        return (op, JsonDocument.Parse(body).RootElement.Clone());
    }

    static void ReadExactly(Stream s, byte[] buffer)
    {
        for (int got = 0; got < buffer.Length;)
        {
            int n = s.Read(buffer, got, buffer.Length - got);
            if (n <= 0) throw new IOException("the pipe closed");
            got += n;
        }
    }

    static void Close()
    {
        var pipe = _pipe;
        _pipe = null;
        try { pipe?.Dispose(); } catch { }
    }

    // Discord takes at most 128 bytes, and nothing shorter than 2 characters.
    static string Clamp(string s)
    {
        if (string.IsNullOrEmpty(s) || s.Length < 2) return null;
        while (Encoding.UTF8.GetByteCount(s) > 128) s = s[..^1];
        return s;
    }
}

[HarmonyPatch]
static class RichPresencePatches
{
    [HarmonyPostfix]
    [HarmonyPatch(typeof(SteamRichPresenceManager), nameof(SteamRichPresenceManager.SetRichPresence), new[] { typeof(string) })]
    static void OnSetRichPresence(string action)
    {
        if (!string.IsNullOrEmpty(action)) DiscordPresence.FromGame(action);
    }

    [HarmonyPostfix]
    [HarmonyPatch(typeof(SteamRichPresenceManager), nameof(SteamRichPresenceManager.ClearRichPresence))]
    static void OnClearRichPresence() => DiscordPresence.FromGame("Playing Suzerain");
}
