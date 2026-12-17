using Il2CppInterop.Runtime;

namespace ModKit.Runtime;

/// <summary>
/// What the game declares about the fields of its database records (<see cref="RecordsIndex.Hints"/>), read from its own
/// classes through IL2CPP reflection: a record file "BillData" is the class BillData, its JSON fields are the class's
/// fields, and the game marks them: ConditionField (a rule), InstructionField (changes), VariableField (a memory item),
/// Localizable (words the player reads), ImageField, LookupField("File") (the name of a record of that file). The enums
/// the game keeps as names (<see cref="RecordsIndex.EnumFields"/>) give their values. Anything that can't be read is
/// left to the values (RecordsIndex reads them anyway).
/// </summary>
public static class RecordsHints
{
    public static RecordsIndex.Hints Read(IEnumerable<string> files, Action<string> warn)
    {
        var h = new RecordsIndex.Hints();
        System.Reflection.Assembly asm;
        try { asm = typeof(Il2Cpp.BillData).Assembly; }
        catch (Exception e) { warn?.Invoke("Records index: the game's classes can't be read (" + e.Message + "); field kinds come from the values."); return h; }
        var types = new Dictionary<string, Type>(StringComparer.Ordinal);
        try { foreach (var t in asm.GetTypes()) if (t.Namespace == "Il2Cpp" || t.DeclaringType?.Namespace == "Il2Cpp") types.TryAdd(t.Name, t); }
        catch (System.Reflection.ReflectionTypeLoadException e) { foreach (var t in e.Types) if (t != null) types.TryAdd(t.Name, t); }
        int read = 0, failed = 0;
        foreach (var file in files)
        {
            if (!types.TryGetValue(file, out var t)) continue;
            try
            {
                var map = new Dictionary<string, string>(StringComparer.Ordinal);
                Fields(Il2CppType.From(t), "", map, 0);
                if (map.Count > 0) { h.Fields[file] = map; read++; }
            }
            catch (Exception e) { failed++; if (failed == 1) warn?.Invoke($"Records index: the fields of {file} can't be read ({e.Message}); their kinds come from the values."); }
        }
        foreach (var (_, en) in RecordsIndex.EnumFields)
        {
            if (!types.TryGetValue(en, out var et) || !et.IsEnum) continue;
            try { h.Enums[en] = Enum.GetNames(et); } catch { }
        }
        if (failed > 1) warn?.Invoke($"Records index: the fields of {failed} files can't be read; their kinds come from the values.");
        return h;
    }

    static void Fields(Il2CppSystem.Type type, string prefix, Dictionary<string, string> map, int depth)
    {
        if (type == null || depth > 6) return;
        foreach (var f in type.GetFields())
        {
            if (f == null || f.IsStatic) continue;
            var path = prefix + f.Name;
            string kind = null, lookup = null;
            foreach (var a in f.GetCustomAttributes(false))
            {
                var an = a?.GetIl2CppType()?.Name;
                switch (an)
                {
                    case "ConditionFieldAttribute": kind = "rule"; break;
                    case "InstructionFieldAttribute": kind = "lua"; break;
                    case "VariableFieldAttribute": kind = "variable"; break;
                    case "ImageFieldAttribute": kind = "image"; break;
                    case "LocalizableAttribute": kind ??= "text"; break;
                    case "LookupFieldAttribute": lookup = a.TryCast<Il2Cpp.LookupFieldAttribute>()?.EntityType; break;
                }
            }
            var ft = f.FieldType;
            var tn = ft?.Name ?? "";
            if (ft != null && ft.IsGenericType && tn.StartsWith("List", StringComparison.Ordinal))
            {
                var el = ft.GetGenericArguments()[0];
                if (el.FullName == "System.String")
                {
                    if (!string.IsNullOrEmpty(lookup)) map[path] = "refs:" + lookup;
                    else if (kind == "variable") map[path] = "variables";
                    else map[path] = "strings";
                }
                else if (el.IsPrimitive) map[path] = "numbers";
                else if (!el.IsEnum) { map[path] = "list"; Fields(el, path + ".*.", map, depth + 1); }
                continue;
            }
            if (ft?.FullName == "System.String")
            {
                if (!string.IsNullOrEmpty(lookup)) map[path] = "ref:" + lookup;
                else if (kind != null) map[path] = kind;
                continue;
            }
            if (ft != null && !ft.IsPrimitive && !ft.IsEnum && !ft.IsArray && ft.FullName?.StartsWith("System.", StringComparison.Ordinal) == false)
                Fields(ft, path + ".", map, depth + 1);
        }
    }
}
