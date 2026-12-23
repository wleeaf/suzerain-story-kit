using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>One thing a click (or the scene's start) does.</summary>
public sealed class SceneAct { public string Kind, Value; public object To; }
/// <summary>What clicking an object does: the first click the first turn, the next click the next one. After the last
/// turn: "repeat" it (the default), "cycle" back to the first, or "stop" being clickable.</summary>
public sealed class SceneRule { public string Object, Label, Then = "repeat"; public List<List<SceneAct>> Turns = new(); }
/// <summary>A 3D scene a conversation can play: a .glb file, and what its objects do.</summary>
public sealed class Scene3DSpec
{
    public string Name, Mod, Model, Path, Camera, Result;
    public List<SceneAct> Start = new();
    public List<SceneRule> Clicks = new();
    /// <summary>The light everywhere in the scene (red, green, blue, 0 to 1), and how strong the file's own lights are.</summary>
    public float[] Ambient = { .02f, .022f, .03f };
    public double Brightness = 1;
    /// <summary>The mod's code runs it (StoryKit.Scenes): what it can do isn't all in this file.</summary>
    public bool Code;
}

/// <summary>kit/Scene3D.json: 3D scenes, each a .glb file in the mod's scenes/ folder and what clicking its objects
/// does. A conversation plays one with a FlowRoll step (RollType "StoryKit.Scene3D", DisplayName the scene's name); the
/// word the scene ends with goes into its result variable, and the conversation goes on from the step's first output,
/// or from its second when the scene couldn't be shown.</summary>
public static class Scene3DKit
{
    public const int Format = 1;
    public const string FileType = "Scene3D", RollType = "StoryKit.Scene3D";
    public static readonly string[] Acts = { "say", "play", "show", "hide", "toggle", "set", "end" }, Thens = { "repeat", "cycle", "stop" };

    public static List<Scene3DSpec> Parse(JsonElement root, string modId, string modDir, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "3D scene", modId, problems, (o, p) =>
        {
            var x = new Scene3DSpec { Name = WarKit.Str(o, "name"), Mod = modId, Model = WarKit.Str(o, "model"), Camera = WarKit.Str(o, "camera"), Result = WarKit.Str(o, "result"), Brightness = KitDoc.Num(o, "brightness", 0, 20, p) ?? 1, Code = o.TryGetProperty("code", out var co) && co.ValueKind == JsonValueKind.True };
            if (o.TryGetProperty("ambient", out var am))
            {
                var h = am.ValueKind == JsonValueKind.String ? am.GetString().TrimStart('#') : "";
                if (h.Length == 6 && int.TryParse(h, System.Globalization.NumberStyles.HexNumber, null, out var c)) x.Ambient = new[] { (c >> 16 & 255) / 255f, (c >> 8 & 255) / 255f, (c & 255) / 255f };
                else p.Add("\"ambient\" must be a colour like \"#10131c\"");
            }
            if (o.TryGetProperty("start", out var st)) x.Start = List(st, "start", p);
            if (o.TryGetProperty("clicks", out var cl))
            {
                if (cl.ValueKind != JsonValueKind.Array) p.Add("\"clicks\" must be a list");
                else foreach (var c in cl.EnumerateArray())
                {
                    var k = new SceneRule { Object = WarKit.Str(c, "object"), Label = WarKit.Str(c, "label"), Then = WarKit.Str(c, "then") ?? "repeat" };
                    if (k.Object == null) { p.Add("a click has no \"object\" (the object's name in the 3D file)"); continue; }
                    var where = $"the click on {k.Object}";
                    if (x.Clicks.Any(q => q.Object == k.Object)) p.Add($"{k.Object} has two clicks; put them in one, as turns");
                    if (!Thens.Contains(k.Then)) p.Add($"{where}: \"then\" is {k.Then}; use one of {string.Join(", ", Thens)}");
                    if (!c.TryGetProperty("do", out var d) || d.ValueKind != JsonValueKind.Array || d.GetArrayLength() == 0) { p.Add($"{where} has no \"do\" list"); continue; }
                    // One list of steps, or a list of such lists: a turn for each click.
                    if (d.EnumerateArray().All(e => e.ValueKind == JsonValueKind.Array)) foreach (var turn in d.EnumerateArray()) k.Turns.Add(List(turn, where, p));
                    else k.Turns.Add(List(d, where, p));
                    x.Clicks.Add(k);
                }
            }
            if (x.Model == null) { p.Add("has no \"model\" (a .glb file in the mod's scenes folder)"); return (x.Name, x); }
            if (x.Model.Contains("..") || System.IO.Path.IsPathRooted(x.Model)) { p.Add($"\"model\" must be a file in the mod's scenes folder, not {x.Model}"); return (x.Name, x); }
            x.Path = System.IO.Path.Combine(modDir, "scenes", x.Model.Replace('/', System.IO.Path.DirectorySeparatorChar));
            if (!File.Exists(x.Path)) { p.Add($"scenes/{x.Model} is not in the mod"); return (x.Name, x); }
            try { Check(x, Glb.ReadOutline(x.Path), p); }
            catch (Exception e) when (e is FormatException or JsonException or IOException) { p.Add($"scenes/{x.Model} {(e is FormatException ? e.Message : "can't be read: " + e.Message)}"); }
            return (x.Name, x);
        });

    static List<SceneAct> List(JsonElement a, string where, List<string> p)
    {
        var r = new List<SceneAct>();
        if (a.ValueKind != JsonValueKind.Array) { p.Add($"{where}: the steps must be a list"); return r; }
        foreach (var e in a.EnumerateArray())
        {
            var k = e.ValueKind == JsonValueKind.Object ? e.EnumerateObject().Where(q => q.Name != "to").ToArray() : null;
            if (k == null || k.Length != 1 || !Acts.Contains(k[0].Name) || k[0].Value.ValueKind != JsonValueKind.String) { p.Add($"{where}: {e.GetRawText()} is not a step; write one of {string.Join(", ", Acts)} with a text, like {{\"say\": \"Hello.\"}}"); continue; }
            var act = new SceneAct { Kind = k[0].Name, Value = k[0].Value.GetString() };
            if (act.Kind == "set")
            {
                if (e.TryGetProperty("to", out var to)) act.To = to.ValueKind switch { JsonValueKind.True => true, JsonValueKind.False => false, JsonValueKind.Number => to.GetDouble(), JsonValueKind.String => to.GetString(), _ => null };
                if (act.To == null) { p.Add($"{where}: \"set\": \"{act.Value}\" needs a \"to\" (true, false, a number or a text)"); continue; }
            }
            r.Add(act);
        }
        return r;
    }

    /// <summary>The names the scene uses against those in its 3D file.</summary>
    public static void Check(Scene3DSpec x, Glb.Outline o, List<string> p)
    {
        static string Near(string want, List<string> have) => have.FirstOrDefault(h => string.Equals(h, want, StringComparison.OrdinalIgnoreCase)) is { } h ? $"; there is \"{h}\" (names must match exactly)" : "";
        void Object(string name, string where) { if (!o.Objects.Contains(name)) p.Add($"{where}: scenes/{x.Model} has no object \"{name}\"{Near(name, o.Objects)}"); }
        void Acts(IEnumerable<SceneAct> acts, string where)
        {
            foreach (var a in acts)
                if (a.Kind is "show" or "hide" or "toggle") Object(a.Value, where);
                else if (a.Kind == "play" && !o.Clips.Contains(a.Value)) p.Add($"{where}: scenes/{x.Model} has no movement \"{a.Value}\"{Near(a.Value, o.Clips)}{(o.Clips.Count > 0 ? "; it has " + string.Join(", ", o.Clips) : "")}");
        }
        if (o.Cameras.Count == 0) p.Add($"scenes/{x.Model} has no camera; add one and export with cameras on (in Blender: Include, Cameras)");
        else if (x.Camera != null && !o.Cameras.Contains(x.Camera)) p.Add($"scenes/{x.Model} has no camera \"{x.Camera}\"{Near(x.Camera, o.Cameras)}");
        Acts(x.Start, "start");
        foreach (var c in x.Clicks) { Object(c.Object, "clicks"); foreach (var t in c.Turns) Acts(t, $"the click on {c.Object}"); }
        if (x.Code) { if (x.Result == null) p.Add("has no \"result\" (the story variable the word it ends with goes into)"); }
        else if (!x.Clicks.Any(c => c.Turns.Any(t => t.Any(a => a.Kind == "end")))) p.Add("nothing in it ends the scene; give a click an \"end\" step, or say \"code\": true if the mod's code runs it");
        else if (x.Result == null) p.Add("has no \"result\" (the story variable the word it ends with goes into)");
    }
}
