using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ModKit.Runtime;

/// <summary>
/// Fingerprints of game content, so an edit written against one version of the game can tell when the game has
/// changed the thing it edits. The same function exists in the editor (lib/fingerprint.ts) and in
/// tools/dialogue-index.py; all three must agree byte for byte.
///   Norm(s)  = s with "\r\n" turned into "\n" and spaces, tabs and line breaks (only those four) trimmed at both ends.
///   Text(s)  = FNV-1a 32-bit over the UTF-8 bytes of Norm(s), as 8 lowercase hex digits.
///   Node(n)  = FNV-1a 32-bit over the UTF-8 bytes of Norm(type) + US + Norm(Speaker) + US + Norm(Text) + US +
///              Norm(MenuText) + US + Norm(Expression), US = "\u001f" (not normalised again); from dialogue format 11
///              (Story Kit 0.3.0) followed by US + Norm(StageDirections) when a line has stage directions, so an edit
///              notices when the game changes who joins, the music or an achievement of the line. A line without stage
///              directions keeps the fingerprint it had. NodeBefore11(n) is the older form (no stage directions), which
///              an edit written against an older index carries: the runtime and the editor accept both.
///   Value(v) = Text(v) for a string; for any other JSON value, Text of its canonical form (see Canonical).
/// </summary>
public static class Fingerprint
{
    static readonly char[] Space = { ' ', '\t', '\n', '\r' };
    public static string Norm(string s) => (s ?? "").Replace("\r\n", "\n").Trim(Space);

    public static string Text(string s) => Fnv(Norm(s));

    static string Fnv(string s)
    {
        uint h = 2166136261;
        foreach (var b in Encoding.UTF8.GetBytes(s)) { h ^= b; h *= 16777619; }
        return h.ToString("x8", CultureInfo.InvariantCulture);
    }

    public static string Node(string type, string speaker, string text, string menuText, string expression, string stage = null)
    {
        var s = string.Join("\u001f", Norm(type), Norm(speaker), Norm(text), Norm(menuText), Norm(expression));
        var sd = Norm(stage);
        return Fnv(sd.Length > 0 ? s + "\u001f" + sd : s);
    }

    /// <summary>A flow node record's fingerprint ("FlowDialogueFragment" for an item of FlowDialogueFragmentData).</summary>
    public static string Node(string type, JsonObject n) =>
        Node(type, Str(n, "Speaker"), Str(n, "Text"), Str(n, "MenuText"), Str(n, "Expression"), Str(n, "StageDirections"));

    /// <summary>The fingerprint a dialogue index before format 11 gave the node (its stage directions left out).</summary>
    public static string NodeBefore11(string type, JsonObject n) =>
        Node(type, Str(n, "Speaker"), Str(n, "Text"), Str(n, "MenuText"), Str(n, "Expression"));

    /// <summary>Whether an edit's fingerprint fits the node: the current form, or the older one an edit written against
    /// a dialogue index before format 11 carries.</summary>
    public static bool NodeFits(string type, JsonObject n, string expect) =>
        !string.IsNullOrEmpty(expect) && (Node(type, n) == expect || NodeBefore11(type, n) == expect);

    public static string Value(JsonNode v) => v is JsonValue jv && jv.TryGetValue<string>(out var s) ? Text(s) : Text(Canonical(v));

    /// <summary>A JSON value as text that does not depend on spacing or key order: keys sorted (ordinal), numbers as
    /// the shortest round-trip form ("1", "0.5"), strings with only the escapes JSON needs.</summary>
    public static string Canonical(JsonNode v)
    {
        var sb = new StringBuilder();
        void W(JsonNode x)
        {
            switch (x)
            {
                case null: sb.Append("null"); break;
                case JsonObject o:
                    sb.Append('{');
                    bool first = true;
                    foreach (var (k, val) in o.OrderBy(p => p.Key, StringComparer.Ordinal))
                    {
                        if (!first) sb.Append(','); first = false;
                        JsonText.String(sb, k); sb.Append(':'); W(val);
                    }
                    sb.Append('}'); break;
                case JsonArray a:
                    sb.Append('[');
                    for (int i = 0; i < a.Count; i++) { if (i > 0) sb.Append(','); W(a[i]); }
                    sb.Append(']'); break;
                case JsonValue jv:
                    if (jv.TryGetValue<string>(out var s)) JsonText.String(sb, s);
                    else if (jv.TryGetValue<bool>(out var b)) sb.Append(b ? "true" : "false");
                    else if (jv.TryGetValue<double>(out var d)) sb.Append(JsonText.Number(d));
                    else
                    {
                        var el = jv.GetValue<JsonElement>();
                        if (el.ValueKind == JsonValueKind.Number) sb.Append(JsonText.Number(el.GetDouble()));
                        else if (el.ValueKind == JsonValueKind.True || el.ValueKind == JsonValueKind.False) sb.Append(el.ValueKind == JsonValueKind.True ? "true" : "false");
                        else if (el.ValueKind == JsonValueKind.String) JsonText.String(sb, el.GetString());
                        else sb.Append("null");
                    }
                    break;
            }
        }
        W(v);
        return sb.ToString();
    }

    static string Str(JsonObject n, string k) => n[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";
}

/// <summary>A small JSON writer whose output is the same as Python's json.dumps(ensure_ascii=False,
/// separators=(",", ":")), so the dialogue index the runtime writes and the one tools/dialogue-index.py writes can be
/// compared byte for byte.</summary>
public static class JsonText
{
    public static void String(StringBuilder sb, string s)
    {
        sb.Append('"');
        foreach (var c in s)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                case '\b': sb.Append("\\b"); break;
                case '\f': sb.Append("\\f"); break;
                default:
                    if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                    else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
    }

    /// <summary>A number the way JavaScript's String() and Python's repr() write it for the values game data holds
    /// (integers without a decimal point, other values in their shortest round-trip form).</summary>
    public static string Number(double d)
    {
        if (d == Math.Floor(d) && Math.Abs(d) < 1e15) return ((long)d).ToString(CultureInfo.InvariantCulture);
        return d.ToString("R", CultureInfo.InvariantCulture);
    }

    /// <summary>A parsed JSON value as compact text (numbers keep their source text, as Python's json reads and writes
    /// the integers and decimals game files hold).</summary>
    public static void Element(StringBuilder sb, JsonElement e)
    {
        switch (e.ValueKind)
        {
            case JsonValueKind.Object:
                sb.Append('{');
                bool first = true;
                foreach (var p in e.EnumerateObject())
                {
                    if (!first) sb.Append(','); first = false;
                    String(sb, p.Name); sb.Append(':'); Element(sb, p.Value);
                }
                sb.Append('}'); break;
            case JsonValueKind.Array:
                sb.Append('[');
                bool f2 = true;
                foreach (var x in e.EnumerateArray()) { if (!f2) sb.Append(','); f2 = false; Element(sb, x); }
                sb.Append(']'); break;
            case JsonValueKind.String: String(sb, e.GetString()); break;
            case JsonValueKind.Number: sb.Append(e.GetRawText()); break;
            case JsonValueKind.True: sb.Append("true"); break;
            case JsonValueKind.False: sb.Append("false"); break;
            default: sb.Append("null"); break;
        }
    }
}

/// <summary>Reads the items of a game database file one at a time, without building the whole file in memory (the
/// dialogue file is over a hundred megabytes).</summary>
public static class FlowItems
{
    public static void Each(string json, Action<JsonElement> each)
    {
        if (string.IsNullOrEmpty(json)) return;
        Each(Encoding.UTF8.GetBytes(json.TrimStart('﻿')), each);
    }

    public static void Each(byte[] bytes, Action<JsonElement> each)
    {
        var reader = new Utf8JsonReader(bytes, new JsonReaderOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true });
        if (!reader.Read() || reader.TokenType != JsonTokenType.StartObject) return;
        while (reader.Read())
        {
            if (reader.TokenType == JsonTokenType.EndObject && reader.CurrentDepth == 0) break;
            if (reader.TokenType != JsonTokenType.PropertyName) continue;
            bool isItems = reader.ValueTextEquals("items");
            reader.Read();
            if (!isItems || reader.TokenType != JsonTokenType.StartArray) { reader.Skip(); continue; }
            while (reader.Read() && reader.TokenType != JsonTokenType.EndArray)
            {
                if (reader.TokenType != JsonTokenType.StartObject) { reader.Skip(); continue; }
                using var doc = JsonDocument.ParseValue(ref reader);
                each(doc.RootElement);
            }
            return;
        }
    }

    public static string Str(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    public static bool True(JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;

    /// <summary>The flow node files the game parses, with the node type each holds ("FlowHub" for FlowHubData).</summary>
    public static readonly string[] NodeFiles =
    {
        "FlowDialogueData", "FlowFragmentData", "FlowDialogueFragmentData", "FlowConditionData", "FlowInstructionData",
        "FlowHubData", "FlowJumpData", "FlowConnectorData", "FlowCommentData", "FlowRollData",
    };
    public static string TypeOf(string file) => file.EndsWith("Data", StringComparison.Ordinal) ? file[..^4] : file;
}
