using System.Reflection;
using System.Runtime.Loader;
using System.Text;
using StoryKit;

namespace ModKit.Runtime;

/// <summary>
/// Story mods' C# (StoryMods/&lt;mod&gt;/code/): compiled while the game loads (<see cref="CodeCompiler"/>, in the
/// background), loaded when the database is ready, and run behind the fence: every call into a mod's code is caught,
/// logged with the mod's name, and after a few errors that mod's code is switched off while its data keeps playing.
/// </summary>
static class CodeMods
{
    sealed class Entry
    {
        public StoryMod Mod;
        public Owner Owner;
        public CodeCompiler.Result Build;
        public readonly List<Assembly> Assemblies = new();
        public readonly List<StoryCode> Codes = new();
        public readonly List<StoryCode> Updating = new();
        /// <summary>Being compiled; null for a mod without source.</summary>
        public Task Building;
        /// <summary>Loaded and started (or tried).</summary>
        public bool Started;
        /// <summary>The player switched the mod off (ModSwitch).</summary>
        public bool Off;
    }

    static readonly List<Entry> Entries = new();
    static CodeLibraries _libraries;

    /// <summary>Mods with code (for the save slots the merge declares).</summary>
    internal static IEnumerable<StoryMod> WithCode => Entries.Select(e => e.Mod);

    static bool HasCode(StoryMod m) => m.CodeSources.Count > 0 || m.CodeLibraries.Count > 0;

    /// <summary>From Plugin.Initialize, and for a mod the player switches on later: starts compiling the mods' code on a
    /// background thread.</summary>
    public static void Begin(IEnumerable<StoryMod> mods)
    {
        var fresh = mods.Where(HasCode).Select(m => new Entry { Mod = m }).ToList();
        if (fresh.Count == 0) return;
        if (Entries.Count == 0)
        {
            WireApi();
            ForeignMods.GuardPatches();
            AssemblyLoadContext.Default.Resolving += ResolveFromCode;
        }
        Entries.AddRange(fresh);
        _libraries = new CodeLibraries(Entries.SelectMany(e => e.Mod.CodeLibraries));
        var refs = References();
        var stamp = Stamp();
        var cache = Path.Combine(Plugin.ModsDir, ".code");
        var building = Task.Run(() =>
        {
            foreach (var e in fresh)
            {
                if (e.Mod.CodeSources.Count == 0) continue;
                try { e.Build = CodeCompiler.Build(e.Mod.Id, e.Mod.Dir, e.Mod.CodeSources, e.Mod.CodeLibraries, refs, cache, stamp); }
                catch (Exception x) { e.Build = new CodeCompiler.Result { Ok = false, Errors = { "the compiler failed: " + x.Message } }; }
            }
        });
        foreach (var e in fresh) e.Building = building;
    }

    /// <summary>The player switched a mod off: its code hears it, then nothing of it runs (events, Update, functions for
    /// the story's scripts, Harmony patches, components) until <see cref="SwitchOn"/>.</summary>
    internal static void SwitchOff(StoryMod m)
    {
        var e = Entries.Find(x => x.Mod == m);
        if (e == null || e.Off) return;
        e.Off = true;
        if (e.Owner == null) return;
        foreach (var c in e.Codes) StoryKit.KitCore.Guard(e.Owner, $"{c.GetType().Name}.SwitchedOff", c.SwitchedOff);
        int patches = 0, components = 0;
        foreach (var asm in Own(e)) { patches += StoryKit.Foreign.PatchShelf.Take(asm); components += ModComponents.Stop(asm); }
        e.Owner.Paused = true;
        Plugin.Log.Msg($"{m.Id}: its code is off ({patches} Harmony patch(es) and {components} component(s) with it).");
    }

    /// <summary>The player switched a mod on: its code goes on where it was, or is compiled now and started once the game's
    /// scene is loaded again (<see cref="Start"/>).</summary>
    internal static void SwitchOn(StoryMod m)
    {
        var e = Entries.Find(x => x.Mod == m);
        if (e == null) { Begin(new[] { m }); return; }
        if (!e.Off) return;
        e.Off = false;
        if (e.Owner == null) return;   // never started: Start does it
        var problems = new List<string>();
        int patches = 0;
        foreach (var asm in Own(e)) { patches += StoryKit.Foreign.PatchShelf.PutBack(asm, problems); ModComponents.Go(asm); }
        e.Owner.Paused = false;
        foreach (var why in problems) Plugin.Log.Warning($"{m.Id}: a Harmony patch of it couldn't be put back: {why}");
        foreach (var c in e.Codes) StoryKit.KitCore.Guard(e.Owner, $"{c.GetType().Name}.SwitchedOn", c.SwitchedOn);
        Plugin.Log.Msg($"{m.Id}: its code is on again ({patches} Harmony patch(es) put back).");
    }

    /// <summary>The mod's assemblies, without a library it shares with another mod that loaded it first.</summary>
    static IEnumerable<Assembly> Own(Entry e) => e.Assemblies.Where(a => StoryKit.KitCore.Owners.TryGetValue(a, out var o) && o == e.Owner);

    /// <summary>The mod's code needs its saved-data variable declared, and the database as it is doesn't have it.</summary>
    internal static bool NeedsSlot(StoryMod m) => HasCode(m) && !GameBridge.Declared(GameBridge.SlotOf(m.Id));

    static bool _wired;

    /// <summary>Plugs the game in behind the API: for story mods' code, and for compat code that other loaders' mods run
    /// through (a SuzerainModdingKit stand-in). Once.</summary>
    internal static void WireApi()
    {
        if (_wired) return;
        _wired = true;
        StoryKit.KitCore.Game = GameBridge.Instance;
        Story.Fragments = GameBridge.Instance;
        Keys.Input = GameBridge.Instance;
        Game.Window = CodeScreen.Instance;
        Ui.View = CodeScreen.Instance;
        StoryKit.KitCore.RuntimeError = s => Plugin.Log.Error("Story code: " + s);
        // What mods go on with after an await comes back to this thread, the game's (Pump), behind their fences.
        MainThread.Error = s => Plugin.Log.Error("Story code: " + s);
        MainThread.Attach(KitCore.Ambient);
        StoryKit.Foreign.ForeignHost.EnterAsync = f => MainThread.Enter((ModContext)(f.Async ??= new ModContext(run => f.Run(KitCore.AfterAwait, run), () => f.Off)));
        StoryKit.Foreign.ForeignHost.LeaveAsync = MainThread.Leave;
        StoryKit.KitCore.OnDisabled = (o, where, msg) =>
        {
            if (Foreign.TryGetValue(o, out var asm))
            {
                // A foreign mod's API calls failed too often: its fence switches the whole mod off.
                StoryKit.Foreign.ForeignHost.FenceOf(asm)?.SwitchOff($"its Story Kit calls failed in {where} ({msg})");
                return;
            }
            Plugin.Problems.Add(new(o.Mod.Id, "code", $"its code was switched off in this session: it failed in {where} ({msg})."));
        };
    }

    static readonly Dictionary<Owner, Assembly> Foreign = new();

    /// <summary>An assembly of another loader's mod (or a compat stand-in): it gets an owner, so API calls from it are
    /// fenced and logged under its name.</summary>
    internal static void Adopt(Assembly asm, string id, string name, string version, string folder)
    {
        if (asm == null || StoryKit.KitCore.Owners.ContainsKey(asm)) return;
        var info = new ModInfo(id, name, version, folder);
        var log = new ModLog((level, text) =>
        {
            var line = $"[{name}] {text}";
            if (level == 2) Plugin.Log.Error(line); else if (level == 1) Plugin.Log.Warning(line); else Plugin.Log.Msg(line);
        });
        var owner = new Owner(info, log);
        StoryKit.KitCore.Owners[asm] = owner;
        Foreign[owner] = asm;
    }

    /// <summary>The player switched another loader's mod off or on: its Story Kit API handlers with it.</summary>
    internal static void Pause(Assembly asm, bool off)
    {
        if (asm != null && StoryKit.KitCore.Owners.TryGetValue(asm, out var o) && Foreign.ContainsKey(o)) o.Paused = off;
    }

    /// <summary>A foreign mod's fence switched it off: its API handlers stop too.</summary>
    internal static void Disown(Assembly asm)
    {
        if (asm != null && StoryKit.KitCore.Owners.TryGetValue(asm, out var o) && Foreign.ContainsKey(o)) o.Disabled = true;
    }

    /// <summary>What a mod's code may use: the API, .NET, the game's code (KitLoader's interop assemblies) and the
    /// libraries the game's code needs (Il2CppInterop, Harmony), for mods that reach past the API.</summary>
    static List<string> References()
    {
        var list = new List<string> { typeof(StoryCode).Assembly.Location };
        var tpa = (AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") as string ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries);
        list.AddRange(tpa.Where(p => !Path.GetFileName(p).StartsWith("Microsoft.CodeAnalysis", StringComparison.OrdinalIgnoreCase)));
        var interop = Path.Combine(Plugin.Host.GameRoot, "KitLoader", "Interop");
        if (Directory.Exists(interop)) list.AddRange(Directory.GetFiles(interop, "*.dll").OrderBy(p => p, StringComparer.Ordinal));
        var core = Path.GetDirectoryName(typeof(HarmonyLib.Harmony).Assembly.Location);
        foreach (var n in new[] { "0Harmony", "Il2CppInterop.Runtime", "Il2CppInterop.Common", "KitLoader.Api" })
        {
            var p = Path.Combine(core, n + ".dll");
            if (File.Exists(p)) list.Add(p);
        }
        return list;
    }

    static string Stamp()
    {
        var game = Path.Combine(Plugin.Host.GameRoot, "KitLoader", "Interop", "Assembly-CSharp.dll");
        return $"runtime {Plugin.Version}\napi {CodeCompiler.ModuleIdOf(typeof(StoryCode).Assembly.Location)}\ngame {CodeCompiler.ModuleIdOf(game)}";
    }

    static Assembly ResolveFromCode(AssemblyLoadContext ctx, AssemblyName name) =>
        _libraries.FileOf(name.Name) is { } lib ? ctx.LoadFromAssemblyPath(lib) : null;

    /// <summary>From the database's load (before the load report): waits for the compiler, loads the code of each mod that
    /// hasn't started yet and calls its Start.</summary>
    public static void Start()
    {
        var waiting = Entries.Where(e => !e.Started && !e.Off).ToList();
        if (waiting.Count == 0) return;
        try
        {
            // In short waits, each a sign that it is the kit that waits, not a mod for its own async code (MainThread).
            var sw = System.Diagnostics.Stopwatch.StartNew();
            var building = Task.WhenAll(waiting.Select(e => e.Building ?? Task.CompletedTask));
            while (!building.Wait(MainThread.StuckMs / 4) && sw.Elapsed < TimeSpan.FromMinutes(3)) MainThread.Beat();
            if (!building.IsCompleted)
                Plugin.Log.Error("Story code: compiling the mods' code took over 3 minutes; mods whose code isn't ready run without it.");
        }
        catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); }
        foreach (var e in waiting) { e.Started = true; Load(e); }
        // The settings the mods asked for in Start, written once for all of them.
        try { Settings.FlushAll(); } catch (Exception x) { Plugin.Log.Warning("Story code: settings: " + x.Message); }
        CodeHooks.Active = true;
        // The saved-data variables the merge declared: the game keeps only declared variables in its saves.
        try
        {
            var missing = waiting.Where(e => e.Owner != null && !e.Owner.Disabled).Select(e => GameBridge.SlotOf(e.Mod.Id)).Where(n => !GameBridge.Declared(n)).ToList();
            if (missing.Count > 0) Plugin.Log.Error($"Story code: the game didn't take the saved-data variable(s) {string.Join(", ", missing)}; saved data lasts only until the game closes.");
        }
        catch (Exception x) { Plugin.Log.Warning("Story code: saved data check: " + x.Message); }
    }

    static void Load(Entry e)
    {
        var m = e.Mod;
        var info = new ModInfo(m.Id, m.Name, m.Version, m.Dir);
        var log = new ModLog((level, text) =>
        {
            var line = $"[{m.Id}] {text}";
            if (level == 2) Plugin.Log.Error(line); else if (level == 1) Plugin.Log.Warning(line); else Plugin.Log.Msg(line);
        });
        e.Owner = new Owner(info, log);
        if (m.Api > StoryKit.Api.Major)
        {
            Plugin.Problems.Add(new(m.Id, "mod.json", $"its code is written for Story Kit API {m.Api}, and this Story Kit has API {StoryKit.Api.Major}. Update the Story Kit to run it; the mod's data still loads."));
            return;
        }
        var b = e.Build;
        if (b != null)
        {
            if (!b.Ok)
            {
                var shown = b.Errors.Take(8).ToList();
                var more = b.Errors.Count > shown.Count ? $" (and {b.Errors.Count - shown.Count} more)" : "";
                Plugin.Problems.Add(new(m.Id, "code", $"its code doesn't compile, so it runs without it{more}:\n" + string.Join("\n", shown)));
                Plugin.Log.Error($"{m.Id}: code doesn't compile:\n  " + string.Join("\n  ", b.Errors));
                return;
            }
            var fenced = b.Fenced.Count > 0 ? $", {b.Fenced.Count} Harmony patch(es) fenced" : "";
            Plugin.Log.Msg($"{m.Id}: code {(b.FromCache ? "from the cache" : $"compiled in {b.Milliseconds} ms")} ({m.CodeSources.Count} file(s){fenced}).");
            foreach (var w in b.Warnings.Take(5)) Plugin.Log.Warning($"{m.Id}: {w}");
            foreach (var n in b.Notes) Plugin.Log.Warning($"{m.Id}: {n}");
        }
        var files = new List<string>();
        files.AddRange(m.CodeLibraries);
        if (b != null) files.Add(b.Dll);
        foreach (var f in files)
        {
            try
            {
                string note = null;
                var asm = b != null && f == b.Dll ? AssemblyLoadContext.Default.LoadFromAssemblyPath(f) : _libraries.Load(f, AssemblyLoadContext.Default, out note);
                if (note != null) Plugin.Log.Msg($"{m.Id}: {note}");
                e.Assemblies.Add(asm);
                // A library two mods share is the first one's.
                StoryKit.KitCore.Owners.TryAdd(asm, e.Owner);
            }
            catch (Exception x)
            {
                Plugin.Problems.Add(new(m.Id, "code", $"{Path.GetFileName(f)} can't be loaded: {x.Message}"));
                Plugin.Log.Error($"{m.Id}: {Path.GetFileName(f)} can't be loaded: {x}");
            }
        }
        foreach (var asm in e.Assemblies)
        {
            Type[] types;
            try { types = asm.GetTypes(); }
            catch (ReflectionTypeLoadException x)
            {
                types = x.Types.Where(t => t != null).ToArray();
                var why = x.LoaderExceptions.FirstOrDefault()?.Message ?? x.Message;
                Plugin.Problems.Add(new(m.Id, "code", $"part of its code can't be loaded ({why}); it may have been written for another game version."));
            }
            foreach (var t in types.Where(t => t.IsClass && !t.IsAbstract && typeof(StoryCode).IsAssignableFrom(t)).OrderBy(t => t.FullName, StringComparer.Ordinal))
            {
                StoryCode code = null;
                StoryKit.KitCore.Guard(e.Owner, $"{t.Name} (making it)", () =>
                {
                    if (t.GetConstructor(Type.EmptyTypes) == null) throw new MissingMethodException($"{t.Name} needs a constructor without parameters.");
                    code = (StoryCode)Activator.CreateInstance(t);
                });
                if (code == null) continue;
                code.Mod = info;
                code.Log = log;
                e.Codes.Add(code);
                if (t.GetMethod(nameof(StoryCode.Update), Type.EmptyTypes)?.DeclaringType != typeof(StoryCode)) e.Updating.Add(code);
            }
        }
        if (e.Codes.Count == 0 && e.Assemblies.Count > 0 && b != null)
            Plugin.Log.Warning($"{m.Id}: its code has no class that derives from StoryCode, so none of it runs on its own.");
        foreach (var c in e.Codes)
        {
            if (e.Owner.Disabled) break;
            // A Start that throws leaves the mod half set up: its code goes off at once.
            StoryKit.KitCore.Guard(e.Owner, $"{c.GetType().Name}.Start", c.Start, fatal: true);
        }
        if (e.Owner.Disabled) return;
        Plugin.Log.Msg($"{m.Id}: {e.Codes.Count} code class(es) started: {string.Join(", ", e.Codes.Select(c => c.GetType().Name))}.");
    }

    /// <summary>Every frame (Plugin.Update).</summary>
    public static void Update()
    {
        if (Entries.Count == 0) return;
        try { CodeScreen.Update(); } catch (Exception x) { Plugin.Log.Error("Story code: " + x.Message); }
        for (int i = 0; i < Entries.Count; i++)
        {
            var e = Entries[i];
            if (e.Owner == null || e.Owner.Disabled || e.Updating.Count == 0) continue;
            foreach (var c in e.Updating) StoryKit.KitCore.Guard(e.Owner, $"{c.GetType().Name}.Update", c.Update);
        }
    }

    /// <summary>The game is closing: the mods' Game.Quitting, then their changed settings written.</summary>
    public static void Quit()
    {
        if (!Entries.Any(e => e.Started)) return;
        Game.FireQuitting();
        MainThread.Pump();   // no frame comes after this one
        Settings.FlushAll();
    }

    // ---- Saved data: a text variable per mod, declared in the database so the game saves and loads it ----

    /// <summary>The part of a variable name made from a mod id (letters, digits and _).</summary>
    public static string SlotName(string modId) => new string((modId ?? "").Select(c => char.IsLetterOrDigit(c) || c == '_' ? c : '_').ToArray());

    /// <summary>From the merge: declares StoryKit_Saved.&lt;mod&gt; (a text) for every mod with code, so the game keeps it in
    /// saves. Written into the merged _Variables text without parsing it (it holds some 17,000 variables).</summary>
    /// <summary>Other saved-data variables to declare (full name, description): the SMK mods' (SmkBridge).</summary>
    internal static readonly List<(string name, string description)> ExtraSlots = new();

    public static void DeclareSaveSlots(IDatabaseTexts db)
    {
        var on = Entries.Where(e => !e.Off).ToList();
        if (on.Count == 0 && ExtraSlots.Count == 0 || !db.Has("_Variables")) return;
        var json = db.Get("_Variables");
        int end = json.LastIndexOf(']');
        if (end < 0) { Plugin.Log.Error("Story code: the game's variable list has no items list; saved data won't be kept."); return; }
        var sb = new StringBuilder();
        foreach (var e in on)
        {
            var name = GameBridge.SlotOf(e.Mod.Id);
            if (json.Contains("\"" + name + "\"", StringComparison.Ordinal)) continue;
            sb.Append(",{\"id\":\"").Append(SlotId(e.Mod.Id)).Append("\",\"name\":\"").Append(name)
              .Append("\",\"type\":\"String\",\"enumName\":\"\",\"value\":\"\",\"description\":\"Saved data of the story mod ").Append(SlotName(e.Mod.Id)).Append("'s code.\"}");
        }
        foreach (var (name, description) in ExtraSlots)
        {
            if (json.Contains("\"" + name + "\"", StringComparison.Ordinal)) continue;
            sb.Append(",{\"id\":\"").Append(SlotId(name)).Append("\",\"name\":\"").Append(name)
              .Append("\",\"type\":\"String\",\"enumName\":\"\",\"value\":\"\",\"description\":\"").Append(description).Append("\"}");
        }
        if (sb.Length == 0) return;
        // After the last item (or as the first, when the list is empty).
        int before = end - 1;
        while (before >= 0 && char.IsWhiteSpace(json[before])) before--;
        var insert = before >= 0 && json[before] == '[' ? sb.ToString(1, sb.Length - 1) : sb.ToString();
        db.Set("_Variables", json.Substring(0, end) + insert + json.Substring(end));
        // A save keeps only the variables of its story pack's variable sets: StoryKit_Saved joins every pack's.
        if (!SaveSetInPacks(db)) { Plugin.Log.Error("Story code: the game's story packs couldn't be read; saved data won't be kept."); return; }
        Plugin.Log.Msg($"Story code: saved-data variables declared for {on.Count + ExtraSlots.Count} mod(s).");
    }

    /// <summary>Adds StoryKit_Saved to every story pack's VariableSets (the variable families its saves keep).</summary>
    internal static bool SaveSetInPacks(IDatabaseTexts db)
    {
        if (!db.Has("_StoryPacks")) return false;
        if (System.Text.Json.Nodes.JsonNode.Parse(db.Get("_StoryPacks"))?["items"] is not System.Text.Json.Nodes.JsonArray packs) return false;
        bool changed = false;
        foreach (var p in packs)
        {
            if (p is not System.Text.Json.Nodes.JsonObject o) continue;
            if (o["VariableSets"] is not System.Text.Json.Nodes.JsonArray sets) o["VariableSets"] = sets = new System.Text.Json.Nodes.JsonArray();
            if (sets.Any(x => x?.GetValue<string>() == GameBridge.SavedSet)) continue;
            sets.Add(GameBridge.SavedSet);
            changed = true;
        }
        if (changed) db.Set("_StoryPacks", packs.Parent!.ToJsonString());
        return true;
    }

    /// <summary>A fixed id for a mod's saved-data variable (the game's variables have GUIDs).</summary>
    static string SlotId(string modId)
    {
        using var md5 = System.Security.Cryptography.MD5.Create();
        var h = md5.ComputeHash(Encoding.UTF8.GetBytes("storykit-saved:" + modId));
        return new Guid(h).ToString();
    }
}
