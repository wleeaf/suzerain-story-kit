using System.Globalization;
using Il2Cpp;
using Il2CppInterop.Runtime;
using Il2CppMoonSharp.Interpreter;
using StoryKit;

namespace ModKit.Runtime;

/// <summary>
/// The game behind the Story Kit API (api/): what StoryKit.Vars, Script, Story and Keys do, in the game's terms. The API
/// holds no game types, so this file is where a game update lands; mods don't change.
/// </summary>
sealed class GameBridge : IGame, IFragments, IInput
{
    public static readonly GameBridge Instance = new();

    /// <summary>Set when a campaign is started or loaded, cleared at the main menu.</summary>
    internal static bool Playing;

    public bool InGame => Playing && VeinsRuntimeManager.Lua != null;
    public int Turn { get { try { return GameFlow.CurrentTurnNo; } catch { return 0; } } }
    public int StepNo { get { try { return GameFlow.CurrentStepNo; } catch { return 0; } } }

    public string Pack
    {
        get
        {
            try { return StoryPackManager.GetDefinitionOfDetails(StoryPackManager.CurrentStoryPackDetails?.NameInDatabase)?.NameInDatabase ?? ""; }
            catch { return ""; }
        }
    }

    // ---- Variables ----

    public bool IsDeclared(string name) => Declared(name);

    public IEnumerable<string> VarNames()
    {
        var vars = VeinsRuntimeManager.Variables;
        var names = new List<string>();
        if (vars != null) foreach (var kv in vars) names.Add(kv.Key);
        return names;
    }

    public bool HasVar(string name)
    {
        if (string.IsNullOrEmpty(name)) return false;
        try { var r = VeinsLuaHelper.GetVariable(name); return r != null && !r.IsNil; } catch { return false; }
    }

    public object GetVar(string name)
    {
        var r = VeinsLuaHelper.GetVariable(name);
        if (r == null || r.IsNil) return null;
        // LuaResult gives its value only through its As... views: reading its "value" field closes the game (a native
        // crash, which no catch stops). So the text, typed by what the variable is declared as.
        var text = r.AsString ?? "";
        return IsText(name) ? text : StoryKit.Vars.Untyped(text);
    }

    /// <summary>Whether a variable is declared as text (one that isn't declared may hold anything).</summary>
    static bool IsText(string name)
    {
        try
        {
            var vars = VeinsRuntimeManager.Variables;
            return vars != null && vars.ContainsKey(name) && vars[name].Type == VariableValue.VarType.String;
        }
        catch { return false; }
    }

    public void SetVar(string name, object value)
    {
        // As the game's own VeinsLuaHelper.SetVariable writes one (see HudSlots): a Lua literal into the variable table.
        var literal = value switch
        {
            bool b => b ? "true" : "false",
            double d => double.IsFinite(d) ? d.ToString("R", CultureInfo.InvariantCulture) : throw new ArgumentException($"{name}: {d} is not a number a variable can hold"),
            string s => SaveText.Literal(s),
            _ => throw new ArgumentException($"{value?.GetType().Name} can't be a variable"),
        };
        var lua = VeinsRuntimeManager.Lua ?? throw new InvalidOperationException("the game's script is not running");
        lua.ExecuteRaw($"Variable[{SaveText.Literal(name)}] = {literal}");
    }

    // ---- Script ----

    public void Run(string code) => VeinsLuaHelper.RunInstant(code);
    public bool Check(string rule) => VeinsLuaHelper.IsTrue(rule);

    public object Eval(string expression) => VeinsRuntimeManager.Lua.TryEval(expression, out var result) ? Managed(result) : null;

    /// <summary>A Lua value as the API gives it: a bool, a double (every number), a string or null.</summary>
    static object Managed(Il2CppSystem.Object result)
    {
        if (result == null) return null;
        var t = result.GetIl2CppType().FullName;
        return t switch
        {
            "System.Boolean" => result.Unbox<bool>(),
            "System.Double" => result.Unbox<double>(),
            "System.Single" => (double)result.Unbox<float>(),
            "System.Int32" => (double)result.Unbox<int>(),
            "System.Int64" => (double)result.Unbox<long>(),
            "System.String" => IL2CPP.Il2CppStringToManaged(result.Pointer),
            _ => result.ToString(),
        };
    }

    // ---- Functions mods give the game's script ----

    sealed class Fn { public string Name; public Func<object[], object> Call; public Owner Owner; }
    static readonly Dictionary<string, Fn> Functions = new(StringComparer.Ordinal);
    static IntPtr _installedIn;
    // The callbacks the game holds: kept alive here, or the GC would free a delegate Lua still calls.
    static readonly List<object> KeepAlive = new();

    public void AddFunction(string name, Func<object[], object> fn, Owner owner)
    {
        if (Functions.TryGetValue(name, out var had) && had.Owner != owner)
            throw new InvalidOperationException($"Script.Function: {name} is already a function of {had.Owner?.Mod.Name ?? "another mod"}.");
        Functions[name] = new Fn { Name = name, Call = fn, Owner = owner };
        _installedIn = IntPtr.Zero;   // put in again at the next chance
        Install();
    }

    /// <summary>Puts the mods' functions into the game's Lua, once per Lua state (a new game or a load may make a new one).</summary>
    /// <param name="fresh">A state that is about to run its first code: the game tries conditions while it still loads, before
    /// the usual chance comes. They are put in again then, since the variables' tables come in between.</param>
    internal static void Install(Il2CppMoonSharp.Interpreter.Script fresh = null)
    {
        if (Functions.Count == 0) return;
        var lua = fresh;
        if (lua == null)
        {
            var engine = VeinsRuntimeManager.Lua; if (engine == null) return;
            try { lua = engine._lua; } catch { return; }
            if (lua == null || lua.Pointer == _installedIn) return;
        }
        foreach (var f in Functions.Values)
        {
            try
            {
                var parts = f.Name.Split('.');
                var globals = lua.Globals;
                Table table = globals;
                if (parts.Length == 2)
                {
                    var existing = globals.Get(parts[0]);
                    if (existing != null && existing.Type == DataType.Table) table = existing.Table;
                    else { table = new Table(lua); globals.Set(parts[0], DynValue.NewTable(table)); }
                }
                var fn = f;
                Func<ScriptExecutionContext, CallbackArguments, DynValue> managed = (_, args) => CallFunction(fn, args);
                var il2cpp = DelegateSupport.ConvertDelegate<Il2CppSystem.Func<ScriptExecutionContext, CallbackArguments, DynValue>>(managed);
                KeepAlive.Add(managed); KeepAlive.Add(il2cpp);
                table.Set(parts[^1], DynValue.NewCallback(new CallbackFunction(il2cpp, f.Name)));
            }
            catch (Exception e) { Plugin.Log.Error($"Script.Function {f.Name}: cannot give it to the game's script: {e.Message}"); }
        }
        if (fresh != null) return;
        _installedIn = lua.Pointer;
        Plugin.Log.Msg($"Story code: {Functions.Count} function(s) in the game's script ({string.Join(", ", Functions.Keys)}).");
    }

    static DynValue CallFunction(Fn f, CallbackArguments args)
    {
        if (f.Owner != null && f.Owner.Disabled) return DynValue.Nil;
        object result = null;
        var outer = MainThread.Enter(f.Owner?.Context);
        try
        {
            var a = new object[args.Count];
            for (int i = 0; i < a.Length; i++) a[i] = FromLua(args[i]);
            result = f.Call(a);
        }
        catch (Exception e)
        {
            if (f.Owner != null) f.Owner.Fail(e, $"the script function {f.Name}");
            else Plugin.Log.Error($"{f.Name}: {e.Message}");
            return DynValue.Nil;
        }
        finally { MainThread.Leave(outer); }
        return result switch
        {
            null => DynValue.Nil,
            bool b => DynValue.NewBoolean(b),
            string s => DynValue.NewString(s),
            sbyte or byte or short or ushort or int or uint or long or ulong or float or double or decimal => DynValue.NewNumber(Convert.ToDouble(result, CultureInfo.InvariantCulture)),
            _ => DynValue.NewString(result.ToString()),
        };
    }

    static object FromLua(DynValue v)
    {
        if (v == null) return null;
        return v.Type switch
        {
            DataType.Boolean => v.Boolean,
            DataType.Number => v.Number,
            DataType.String => v.String,
            _ => null,
        };
    }

    // ---- Saved data: one text variable per mod, declared when the database is merged (CodeMods.DeclareSaveSlots) ----

    /// <summary>Whether the game's database declares a variable (only declared variables are kept in saves).</summary>
    public static bool Declared(string name) { var vars = VeinsRuntimeManager.Variables; return vars != null && vars.ContainsKey(name); }

    /// <summary>The variable set of the mods' saved data (added to every story pack's VariableSets).</summary>
    public const string SavedSet = "StoryKit_Saved";

    public static string SlotOf(string modId) => SavedSet + "." + CodeMods.SlotName(modId);

    public string SaveSlot(Owner owner)
    {
        var name = SlotOf(owner.Mod.Id);
        if (!HasVar(name)) return "";
        var text = GetVar(name) as string ?? "";
        if (text.Length == 0) return "";
        try { return System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(text)); }
        catch
        {
            if (!Damaged.TryGetValue(owner, out var told) || told != text) owner.Log.Warn("The saved data in this game is damaged; starting empty.");
            Damaged[owner] = text;
            return "";
        }
    }

    /// <summary>The damaged saved data already warned about (it is read at every use).</summary>
    static readonly Dictionary<Owner, string> Damaged = new();

    public void SetSaveSlot(Owner owner, string json)
    {
        // Base64: a save keeps a text as a Lua literal, and JSON's quotes and backslashes would need the game to escape them.
        SetVar(SlotOf(owner.Mod.Id), Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(json ?? "")));
    }

    // named by the mod's id, as the docs say (StoryMods/.settings/more-decree-slots.json); only characters a file name can't hold are replaced
    public string SettingsPath(Owner owner) => Path.Combine(Plugin.ModsDir, ".settings",
        new string((owner.Mod.Id ?? "").Select(c => char.IsLetterOrDigit(c) || c == '-' || c == '_' || c == '.' ? c : '_').ToArray()).TrimStart('.') + ".json");

    // ---- Story fragments ----

    public bool Enable(string name)
    {
        // The game's own Enable... for the kind of fragment the name is.
        var e = VeinsRuntimeManager.Entities;
        if (e == null) return false;
        if (e.Get("DecisionData", name) != null) { GameFlow.EnableDecision(name); return true; }
        if (e.Get("ConversationData", name) != null) { GameFlow.EnableConversation(name); return true; }
        if (e.Get("BillData", name) != null) { GameFlow.EnableBill(name); return true; }
        if (e.Get("NarrationData", name) != null) { GameFlow.EnableNarration(name); return true; }
        if (e.Get("ReportData", name) != null) { GameFlow.EnableReport(name); return true; }
        if (e.Get("WarFragmentData", name) != null) { GameFlow.EnableWarFragment(name); return true; }
        return false;
    }

    public bool IsDone(string name) { try { return GameFlow.DoneStoryFragmentsNames.Contains(name); } catch { return false; } }
    public bool IsWaiting(string name) { try { return GameFlow.EnabledNotDoneStoryFragmentsNames.Contains(name); } catch { return false; } }

    // ---- Keys ----

    static readonly Dictionary<string, UnityEngine.InputSystem.Key?> KeyNames = new(StringComparer.OrdinalIgnoreCase);

    static UnityEngine.InputSystem.Key? KeyOf(string name)
    {
        if (string.IsNullOrEmpty(name)) return null;
        if (KeyNames.TryGetValue(name, out var k)) return k;
        k = KeyText.TryParse<UnityEngine.InputSystem.Key>(name, out var key) && key != UnityEngine.InputSystem.Key.None ? key : null;
        KeyNames[name] = k;
        return k;
    }

    public bool Exists(string key) => KeyOf(key) != null;

    public bool State(string key, int what)
    {
        var k = KeyOf(key);
        if (k == null) return false;
        var kb = UnityEngine.InputSystem.Keyboard.current;
        if (kb == null) return false;
        var c = kb[k.Value];
        return what switch { 1 => c.wasPressedThisFrame, 2 => c.wasReleasedThisFrame, _ => c.isPressed };
    }
}
