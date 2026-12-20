using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using MelonLoader.Preferences;
using MelonLoader.Utils;
using StoryKit.Foreign;

namespace MelonLoader
{
    /// <summary>
    /// MelonLoader's settings: categories of entries, kept in StoryMods/UserData/MelonPreferences.cfg (a TOML file the
    /// player can edit; the stand-in reads and writes the TOML that MelonLoader's own file uses for plain values:
    /// strings, numbers, true/false, enum names and lists of those).
    /// </summary>
    public static class MelonPreferences
    {
        public static readonly List<MelonPreferences_Category> Categories = new();
        public static readonly List<MelonPreferences_ReflectiveCategory> ReflectiveCategories = new();
        public static readonly MelonEvent<string> OnPreferencesLoaded = new();
        public static readonly MelonEvent<string> OnPreferencesSaved = new();

        internal static string DefaultFile => Path.Combine(MelonEnvironment.UserDataDirectory, "MelonPreferences.cfg");

        static readonly Dictionary<string, TomlDoc> Files = new(StringComparer.OrdinalIgnoreCase);

        /// <summary>The parsed contents of a preferences file (read once, kept so unknown categories survive a save).</summary>
        internal static TomlDoc File(string path)
        {
            path = Path.GetFullPath(path ?? DefaultFile);
            lock (Files)
            {
                if (!Files.TryGetValue(path, out var doc)) Files[path] = doc = TomlDoc.Read(path);
                return doc;
            }
        }

        public static void Load()
        {
            lock (Files) Files.Clear();
            foreach (var c in Categories.ToList()) c.LoadFromFile(false);
            OnPreferencesLoaded.Invoke(DefaultFile);
            StandIn.PreferencesLoaded(DefaultFile);
        }

        public static void Save()
        {
            foreach (var path in Categories.Where(c => c.ShouldSave).Select(c => c.FilePath).Distinct(StringComparer.OrdinalIgnoreCase).ToList())
                WriteFile(path);
            OnPreferencesSaved.Invoke(DefaultFile);
            StandIn.PreferencesSaved(DefaultFile);
        }

        internal static void WriteFile(string path)
        {
            var doc = File(path);
            foreach (var c in Categories.Where(c => c.ShouldSave && string.Equals(c.FilePath, path, StringComparison.OrdinalIgnoreCase)))
                c.WriteTo(doc);
            try { doc.Write(); }
            catch (Exception e) { ForeignHost.Log("MelonLoader").Warning($"Couldn't save {ForeignHost.Relative(doc.Path)}: {e.Message}"); }
        }

        public static MelonPreferences_Category CreateCategory(string identifier) => CreateCategory(identifier, null, false, true);
        public static MelonPreferences_Category CreateCategory(string identifier, string display_name = null) => CreateCategory(identifier, display_name, false, true);

        public static MelonPreferences_Category CreateCategory(string identifier, string display_name = null, bool is_hidden = false, bool should_save = true)
        {
            if (string.IsNullOrEmpty(identifier)) throw new ArgumentNullException(nameof(identifier));
            var c = GetCategory(identifier);
            if (c != null) return c;
            c = new MelonPreferences_Category(identifier, display_name ?? identifier, is_hidden, should_save);
            Categories.Add(c);
            return c;
        }

        public static MelonPreferences_ReflectiveCategory CreateCategory<T>(string identifier, string display_name = null) where T : new()
        {
            var r = ReflectiveCategories.FirstOrDefault(x => x.Identifier == identifier);
            if (r != null) return r;
            r = new MelonPreferences_ReflectiveCategory(identifier, display_name ?? identifier, typeof(T));
            ReflectiveCategories.Add(r);
            r.LoadFromFile(false);
            return r;
        }

        [Obsolete]
        public static MelonPreferences_Entry CreateEntry<T>(string category_identifier, string entry_identifier, T default_value, string display_name, bool is_hidden) =>
            CreateEntry(category_identifier, entry_identifier, default_value, display_name, null, is_hidden, false, null);

        public static MelonPreferences_Entry<T> CreateEntry<T>(string category_identifier, string entry_identifier, T default_value, string display_name = null,
            string description = null, bool is_hidden = false, bool dont_save_default = false, ValueValidator validator = null) =>
            CreateCategory(category_identifier).CreateEntry(entry_identifier, default_value, display_name, description, is_hidden, dont_save_default, validator);

        public static MelonPreferences_Category GetCategory(string identifier) => Categories.FirstOrDefault(c => c.Identifier == identifier);
        public static T GetCategory<T>(string identifier) where T : new()
        {
            var r = ReflectiveCategories.FirstOrDefault(x => x.Identifier == identifier);
            return r == null ? default : r.GetValue<T>();
        }

        public static void SaveCategory<T>(string identifier, bool printmsg = true) => ReflectiveCategories.FirstOrDefault(x => x.Identifier == identifier)?.SaveToFile(printmsg);
        public static MelonPreferences_Entry GetEntry(string category_identifier, string entry_identifier) => GetCategory(category_identifier)?.GetEntry(entry_identifier);
        public static MelonPreferences_Entry<T> GetEntry<T>(string category_identifier, string entry_identifier) => GetCategory(category_identifier)?.GetEntry<T>(entry_identifier);
        public static bool HasEntry(string category_identifier, string entry_identifier) => GetEntry(category_identifier, entry_identifier) != null;

        public static void SetEntryValue<T>(string category_identifier, string entry_identifier, T value)
        {
            var e = GetEntry<T>(category_identifier, entry_identifier);
            if (e != null) e.Value = value;
        }

        public static T GetEntryValue<T>(string category_identifier, string entry_identifier)
        {
            var e = GetEntry<T>(category_identifier, entry_identifier);
            return e == null ? default : e.Value;
        }

        public static void RemoveCategoryFromFile(string filePath, string categoryName)
        {
            var doc = File(filePath);
            if (doc.Tables.Remove(categoryName)) doc.Write();
        }
    }

    public class MelonPreferences_Category
    {
        public readonly List<MelonPreferences_Entry> Entries = new();
        public string Identifier { get; internal set; }
        public string DisplayName { get; set; }
        public bool IsHidden { get; set; }
        public bool IsInlined { get; set; }
        internal bool ShouldSave = true;
        internal string FilePath = MelonPreferences.DefaultFile;

        internal MelonPreferences_Category(string identifier, string displayName, bool isHidden, bool shouldSave)
        {
            Identifier = identifier;
            DisplayName = displayName;
            IsHidden = isHidden;
            ShouldSave = shouldSave;
        }

        [Obsolete]
        public MelonPreferences_Entry CreateEntry<T>(string identifier, T default_value, string display_name, bool is_hidden) =>
            CreateEntry(identifier, default_value, display_name, null, is_hidden, false, null, null);

        public MelonPreferences_Entry<T> CreateEntry<T>(string identifier, T default_value, string display_name, string description, bool is_hidden, bool dont_save_default, ValueValidator validator) =>
            CreateEntry(identifier, default_value, display_name, description, is_hidden, dont_save_default, validator, null);

        public MelonPreferences_Entry<T> CreateEntry<T>(string identifier, T default_value, string display_name = null, string description = null, bool is_hidden = false,
            bool dont_save_default = false, ValueValidator validator = null, string oldIdentifier = null)
        {
            if (string.IsNullOrEmpty(identifier)) throw new ArgumentNullException(nameof(identifier));
            var existing = GetEntry(identifier);
            if (existing != null)
            {
                if (existing is MelonPreferences_Entry<T> same) return same;
                throw new Exception($"Preference entry {Identifier}.{identifier} already exists with type {existing.GetReflectedType().Name}.");
            }
            var e = new MelonPreferences_Entry<T>
            {
                Identifier = identifier,
                DisplayName = display_name ?? identifier,
                Description = description,
                IsHidden = is_hidden,
                DontSaveDefault = dont_save_default,
                Category = this,
                Validator = validator,
            };
            e.SetInitial(default_value);
            var table = MelonPreferences.File(FilePath).Table(Identifier, false);
            string raw = null;
            if (table != null && !table.TryGetValue(identifier, out raw) && !string.IsNullOrEmpty(oldIdentifier)) table.TryGetValue(oldIdentifier, out raw);
            if (raw != null) e.ReadRaw(raw);
            Entries.Add(e);
            return e;
        }

        public bool DeleteEntry(string identifier)
        {
            var e = GetEntry(identifier);
            if (e == null) return false;
            Entries.Remove(e);
            MelonPreferences.File(FilePath).Table(Identifier, false)?.Remove(identifier);
            return true;
        }

        public bool RenameEntry(string identifier, string newIdentifier)
        {
            var e = GetEntry(identifier);
            if (e == null || GetEntry(newIdentifier) != null) return false;
            MelonPreferences.File(FilePath).Table(Identifier, false)?.Remove(identifier);
            e.Identifier = newIdentifier;
            return true;
        }

        public MelonPreferences_Entry GetEntry(string identifier) => Entries.FirstOrDefault(e => e.Identifier == identifier);
        public MelonPreferences_Entry<T> GetEntry<T>(string identifier) => GetEntry(identifier) as MelonPreferences_Entry<T>;
        public bool HasEntry(string identifier) => GetEntry(identifier) != null;

        public void SetFilePath(string filepath) => SetFilePath(filepath, true, true);
        public void SetFilePath(string filepath, bool autoload) => SetFilePath(filepath, autoload, true);

        public void SetFilePath(string filepath, bool autoload, bool printmsg)
        {
            if (string.IsNullOrEmpty(filepath)) { ResetFilePath(); return; }
            if (!Path.IsPathRooted(filepath)) filepath = Path.Combine(MelonEnvironment.GameRootDirectory, filepath);
            FilePath = Path.GetFullPath(filepath);
            if (autoload) LoadFromFile(printmsg);
        }

        public void ResetFilePath() => FilePath = MelonPreferences.DefaultFile;

        public void SaveToFile(bool printmsg = true)
        {
            var doc = MelonPreferences.File(FilePath);
            WriteTo(doc);
            try { doc.Write(); }
            catch (Exception e) { ForeignHost.Log("MelonLoader").Warning($"Couldn't save {ForeignHost.Relative(doc.Path)}: {e.Message}"); }
        }

        public void LoadFromFile(bool printmsg = true)
        {
            var table = MelonPreferences.File(FilePath).Table(Identifier, false);
            if (table == null) return;
            foreach (var e in Entries)
                if (table.TryGetValue(e.Identifier, out var raw)) e.ReadRaw(raw);
        }

        public void DestroyFileWatcher() { }

        internal void WriteTo(TomlDoc doc)
        {
            var table = doc.Table(Identifier, true);
            foreach (var e in Entries)
            {
                if (e.DontSaveDefault && e.IsDefault) { table.Remove(e.Identifier); continue; }
                table[e.Identifier] = e.WriteRaw();
                if (!string.IsNullOrEmpty(e.Description)) doc.SetComment(Identifier, e.Identifier, e.Description);
            }
        }
    }

    public abstract class MelonPreferences_Entry
    {
        public readonly MelonEvent<object, object> OnEntryValueChangedUntyped = new();
        public event Action OnValueChangedUntyped;

        protected MelonPreferences_Entry() { }

        public string Identifier { get; internal set; }
        public string DisplayName { get; set; }
        public string Description { get; set; }
        public string Comment { get; set; }
        public bool IsHidden { get; set; }
        public bool DontSaveDefault { get; set; }
        public MelonPreferences_Category Category { get; internal set; }
        public abstract object BoxedValue { get; set; }
        public abstract object BoxedEditedValue { get; set; }
        public ValueValidator Validator { get; internal set; }

        public string GetExceptionMessage(string submsg) => $"Attempted to {submsg} {DisplayName} when it is a {GetReflectedType().FullName}!";
        public abstract Type GetReflectedType();
        public abstract void ResetToDefault();
        public abstract string GetEditedValueAsString();
        public abstract string GetDefaultValueAsString();
        public abstract string GetValueAsString();

        protected void FireUntypedValueChanged(object old, object neew)
        {
            OnEntryValueChangedUntyped.Invoke(old, neew);
            try { OnValueChangedUntyped?.Invoke(); } catch (Exception e) { ForeignHost.Log("MelonLoader").Error($"{Identifier} changed: {e.Message}"); }
        }

        internal abstract bool IsDefault { get; }
        internal abstract void ReadRaw(string raw);
        internal abstract string WriteRaw();
    }

    public class MelonPreferences_Entry<T> : MelonPreferences_Entry
    {
        public readonly MelonEvent<T, T> OnEntryValueChanged = new();
        public event Action<T, T> OnValueChanged;

        T _value, _edited;

        public MelonPreferences_Entry() { }

        public T DefaultValue { get; set; }

        public T Value
        {
            get => _value;
            set
            {
                if (Validator != null) value = (T)Validator.EnsureValid(value);
                var old = _value;
                _value = value;
                _edited = value;
                if (EqualityComparer<T>.Default.Equals(old, value)) return;
                OnEntryValueChanged.Invoke(old, value);
                try { OnValueChanged?.Invoke(old, value); } catch (Exception e) { ForeignHost.Log("MelonLoader").Error($"{Identifier} changed: {e.Message}"); }
                FireUntypedValueChanged(old, value);
            }
        }

        public T EditedValue { get => _edited; set => _edited = value; }

        public override object BoxedValue { get => _value; set => Value = (T)value; }
        public override object BoxedEditedValue { get => _edited; set => _edited = (T)value; }
        public override Type GetReflectedType() => typeof(T);
        public override void ResetToDefault() => Value = DefaultValue;
        public override string GetEditedValueAsString() => Toml.Format(_edited, typeof(T));
        public override string GetDefaultValueAsString() => Toml.Format(DefaultValue, typeof(T));
        public override string GetValueAsString() => Toml.Format(_value, typeof(T));

        internal void SetInitial(T value)
        {
            DefaultValue = value;
            _value = _edited = value;
        }

        internal override bool IsDefault => EqualityComparer<T>.Default.Equals(_value, DefaultValue);

        internal override void ReadRaw(string raw)
        {
            if (Toml.TryParse(raw, typeof(T), out var v))
            {
                var t = (T)v;
                if (Validator != null && !Validator.IsValid(t)) t = (T)Validator.EnsureValid(t);
                _value = _edited = t;
            }
            else ForeignHost.Log("MelonLoader").Warning($"{Category?.Identifier}.{Identifier} = {raw} in {ForeignHost.Relative(Category?.FilePath)} isn't a {typeof(T).Name}; using {GetValueAsString()}.");
        }

        internal override string WriteRaw() => Toml.Format(_value, typeof(T));
    }
}

namespace MelonLoader.Preferences
{
    public abstract class ValueValidator
    {
        protected ValueValidator() { }
        public abstract bool IsValid(object value);
        public abstract object EnsureValid(object value);
    }

    public interface IValueRange
    {
        object MinValue { get; }
        object MaxValue { get; }
    }

    public class ValueRange<T> : ValueValidator, IValueRange where T : IComparable
    {
        public T MinValue { get; }
        public T MaxValue { get; }
        object IValueRange.MinValue => MinValue;
        object IValueRange.MaxValue => MaxValue;
        public ValueRange(T minValue, T maxValue) { MinValue = minValue; MaxValue = maxValue; }
        public override bool IsValid(object value) => value is T t && t.CompareTo(MinValue) >= 0 && t.CompareTo(MaxValue) <= 0;
        public override object EnsureValid(object value)
        {
            if (value is not T t) return MinValue;
            if (t.CompareTo(MinValue) < 0) return MinValue;
            if (t.CompareTo(MaxValue) > 0) return MaxValue;
            return t;
        }
    }

    /// <summary>A category kept as one object of a class: its public fields and properties are the entries.</summary>
    public class MelonPreferences_ReflectiveCategory
    {
        readonly Type _type;
        object _value;
        string _file = MelonPreferences.DefaultFile;

        internal MelonPreferences_ReflectiveCategory(string identifier, string displayName, Type type)
        {
            Identifier = identifier;
            DisplayName = displayName;
            _type = type;
            _value = Activator.CreateInstance(type);
        }

        public string Identifier { get; }
        public string DisplayName { get; }
        public T GetValue<T>() where T : new() => _value is T t ? t : default;

        public void SetFilePath(string filepath, bool autoload = true, bool printmsg = true)
        {
            _file = string.IsNullOrEmpty(filepath) ? MelonPreferences.DefaultFile : Path.GetFullPath(Path.IsPathRooted(filepath) ? filepath : Path.Combine(MelonEnvironment.GameRootDirectory, filepath));
            if (autoload) LoadFromFile(printmsg);
        }

        public void ResetFilePath() => _file = MelonPreferences.DefaultFile;

        public void SaveToFile(bool printmsg = true)
        {
            var doc = MelonPreferences.File(_file);
            var table = doc.Table(Identifier, true);
            foreach (var f in _type.GetFields(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance))
                table[f.Name] = Toml.Format(f.GetValue(_value), f.FieldType);
            foreach (var p in _type.GetProperties(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance).Where(p => p.CanRead && p.CanWrite && p.GetIndexParameters().Length == 0))
                table[p.Name] = Toml.Format(p.GetValue(_value), p.PropertyType);
            try { doc.Write(); } catch { }
        }

        public void LoadFromFile(bool printmsg = true)
        {
            var table = MelonPreferences.File(_file).Table(Identifier, false);
            if (table == null) return;
            foreach (var f in _type.GetFields(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance))
                if (table.TryGetValue(f.Name, out var raw) && Toml.TryParse(raw, f.FieldType, out var v)) f.SetValue(_value, v);
            foreach (var p in _type.GetProperties(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance).Where(p => p.CanRead && p.CanWrite && p.GetIndexParameters().Length == 0))
                if (table.TryGetValue(p.Name, out var raw) && Toml.TryParse(raw, p.PropertyType, out var v)) p.SetValue(_value, v);
        }

        public void DestroyFileWatcher() { }
    }

    /// <summary>The part of TOML a preferences file uses: [tables] of key = value, where a value is a string, number,
    /// boolean or a one-line array of those. Comments and key order are kept for keys the kit writes.</summary>
    internal sealed class TomlDoc
    {
        public readonly string Path;
        public readonly Dictionary<string, Dictionary<string, string>> Tables = new();
        readonly List<string> _order = new();
        readonly Dictionary<string, string> _comments = new();

        TomlDoc(string path) => Path = path;

        public Dictionary<string, string> Table(string name, bool create)
        {
            if (Tables.TryGetValue(name, out var t)) return t;
            if (!create) return null;
            Tables[name] = t = new Dictionary<string, string>();
            _order.Add(name);
            return t;
        }

        public void SetComment(string table, string key, string comment) => _comments[table + "\n" + key] = comment;

        public static TomlDoc Read(string path)
        {
            var doc = new TomlDoc(path);
            if (!System.IO.File.Exists(path)) return doc;
            Dictionary<string, string> current = null;
            string pending = null;
            string pendingKey = null;
            foreach (var rawLine in System.IO.File.ReadAllLines(path))
            {
                var line = rawLine.Trim();
                if (pendingKey != null)
                {
                    pending += "\n" + line;
                    if (Toml.Balanced(pending)) { current[pendingKey] = pending; pendingKey = null; pending = null; }
                    continue;
                }
                if (line.Length == 0 || line.StartsWith("#")) continue;
                if (line.StartsWith("[") && !line.StartsWith("[["))
                {
                    var end = line.IndexOf(']');
                    var name = end > 0 ? line[1..end].Trim() : line[1..].Trim();
                    if (name.Length > 1 && name[0] == '"' && name[^1] == '"') name = name[1..^1];
                    current = doc.Table(name, true);
                    continue;
                }
                int eq = line.IndexOf('=');
                if (eq <= 0 || current == null) continue;
                var key = line[..eq].Trim();
                if (key.Length > 1 && key[0] == '"' && key[^1] == '"') key = key[1..^1];
                var value = Toml.StripComment(line[(eq + 1)..].Trim());
                if (!Toml.Balanced(value)) { pendingKey = key; pending = value; continue; }
                current[key] = value;
            }
            return doc;
        }

        public void Write()
        {
            var sb = new StringBuilder();
            foreach (var name in _order)
            {
                var t = Tables[name];
                if (sb.Length > 0) sb.Append('\n');
                sb.Append('[').Append(Toml.Key(name)).Append("]\n");
                foreach (var kv in t)
                {
                    if (_comments.TryGetValue(name + "\n" + kv.Key, out var c))
                        foreach (var cl in c.Replace("\r", "").Split('\n')) sb.Append("# ").Append(cl).Append('\n');
                    sb.Append(Toml.Key(kv.Key)).Append(" = ").Append(kv.Value).Append('\n');
                }
            }
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(Path)!);
            var tmp = Path + ".tmp";
            System.IO.File.WriteAllText(tmp, sb.ToString());
            System.IO.File.Move(tmp, Path, true);
        }
    }

    internal static class Toml
    {
        public static string Key(string k) => k.All(c => char.IsLetterOrDigit(c) || c == '_' || c == '-') && k.Length > 0 ? k : Quote(k);

        public static string Quote(string s)
        {
            var sb = new StringBuilder("\"");
            foreach (var c in s ?? "")
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("X4"));
                        else sb.Append(c);
                        break;
                }
            }
            return sb.Append('"').ToString();
        }

        public static bool Balanced(string v)
        {
            int depth = 0;
            bool inStr = false, lit = false;
            for (int i = 0; i < v.Length; i++)
            {
                var c = v[i];
                if (inStr)
                {
                    if (!lit && c == '\\') { i++; continue; }
                    if ((lit && c == '\'') || (!lit && c == '"')) inStr = false;
                    continue;
                }
                if (c == '"' || c == '\'') { inStr = true; lit = c == '\''; }
                else if (c == '[') depth++;
                else if (c == ']') depth--;
            }
            return depth <= 0;
        }

        public static string StripComment(string v)
        {
            bool inStr = false, lit = false;
            for (int i = 0; i < v.Length; i++)
            {
                var c = v[i];
                if (inStr)
                {
                    if (!lit && c == '\\') { i++; continue; }
                    if ((lit && c == '\'') || (!lit && c == '"')) inStr = false;
                    continue;
                }
                if (c == '"' || c == '\'') { inStr = true; lit = c == '\''; }
                else if (c == '#') return v[..i].TrimEnd();
            }
            return v;
        }

        public static string Format(object value, Type type)
        {
            if (value == null) return Quote("");
            var t = Nullable.GetUnderlyingType(type) ?? type;
            if (t == typeof(object)) t = value.GetType();
            if (t == typeof(string)) return Quote((string)value);
            if (t == typeof(bool)) return (bool)value ? "true" : "false";
            if (t.IsEnum) return Quote(value.ToString());
            if (t == typeof(float)) return FormatFloat((float)value);
            if (t == typeof(double)) return FormatFloat((double)value);
            if (t == typeof(decimal)) return ((decimal)value).ToString(CultureInfo.InvariantCulture);
            if (t.IsPrimitive) return Convert.ToString(value, CultureInfo.InvariantCulture);
            if (t == typeof(char)) return Quote(value.ToString());
            var elem = ElementType(t);
            if (elem != null && value is IEnumerable list)
                return "[ " + string.Join(", ", list.Cast<object>().Select(x => Format(x, elem))) + " ]";
            return Quote(value.ToString());
        }

        static string FormatFloat(double d)
        {
            if (double.IsPositiveInfinity(d)) return "inf";
            if (double.IsNegativeInfinity(d)) return "-inf";
            if (double.IsNaN(d)) return "nan";
            var s = d.ToString("R", CultureInfo.InvariantCulture);
            return s.Contains('.') || s.Contains('E') || s.Contains('e') ? s : s + ".0";
        }

        static Type ElementType(Type t)
        {
            if (t.IsArray) return t.GetElementType();
            if (t.IsGenericType && (t.GetGenericTypeDefinition() == typeof(List<>) || t.GetGenericTypeDefinition() == typeof(IList<>) || t.GetGenericTypeDefinition() == typeof(IEnumerable<>)))
                return t.GetGenericArguments()[0];
            return null;
        }

        public static bool TryParse(string raw, Type type, out object value)
        {
            value = null;
            if (raw == null) return false;
            raw = raw.Trim();
            var t = Nullable.GetUnderlyingType(type) ?? type;
            try
            {
                if (t == typeof(string)) return TryString(raw, out var s) && (value = s) != null;
                if (t == typeof(bool))
                {
                    if (raw == "true") { value = true; return true; }
                    if (raw == "false") { value = false; return true; }
                    return false;
                }
                if (t.IsEnum)
                {
                    var name = TryString(raw, out var s) ? s : raw;
                    if (Enum.TryParse(t, name, true, out var e)) { value = e; return true; }
                    return false;
                }
                if (t == typeof(char)) { if (TryString(raw, out var s) && s.Length == 1) { value = s[0]; return true; } return false; }
                if (t == typeof(float) || t == typeof(double) || t == typeof(decimal))
                {
                    var n = raw.Replace("_", "");
                    double d = n switch { "inf" or "+inf" => double.PositiveInfinity, "-inf" => double.NegativeInfinity, "nan" or "+nan" or "-nan" => double.NaN, _ => double.Parse(n, NumberStyles.Float, CultureInfo.InvariantCulture) };
                    value = Convert.ChangeType(d, t, CultureInfo.InvariantCulture);
                    return true;
                }
                if (t.IsPrimitive)
                {
                    var n = raw.Replace("_", "");
                    long l;
                    if (n.StartsWith("0x")) l = Convert.ToInt64(n[2..], 16);
                    else if (n.StartsWith("0b")) l = Convert.ToInt64(n[2..], 2);
                    else if (n.StartsWith("0o")) l = Convert.ToInt64(n[2..], 8);
                    else if (n.Contains('.') || n.Contains('e') || n.Contains('E')) l = (long)double.Parse(n, CultureInfo.InvariantCulture);
                    else if (t == typeof(ulong)) { value = ulong.Parse(n, CultureInfo.InvariantCulture); return true; }
                    else l = long.Parse(n, CultureInfo.InvariantCulture);
                    value = Convert.ChangeType(l, t, CultureInfo.InvariantCulture);
                    return true;
                }
                var elem = ElementType(t);
                if (elem != null && raw.StartsWith("[") && raw.EndsWith("]"))
                {
                    var items = SplitArray(raw[1..^1]);
                    var list = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(elem));
                    foreach (var it in items)
                    {
                        if (!TryParse(it, elem, out var v)) return false;
                        list.Add(v);
                    }
                    if (t.IsArray)
                    {
                        var arr = Array.CreateInstance(elem, list.Count);
                        list.CopyTo(arr, 0);
                        value = arr;
                    }
                    else value = list;
                    return true;
                }
            }
            catch { return false; }
            return false;
        }

        static List<string> SplitArray(string inner)
        {
            var r = new List<string>();
            var sb = new StringBuilder();
            int depth = 0;
            bool inStr = false, lit = false;
            for (int i = 0; i < inner.Length; i++)
            {
                var c = inner[i];
                if (inStr)
                {
                    sb.Append(c);
                    if (!lit && c == '\\' && i + 1 < inner.Length) { sb.Append(inner[++i]); continue; }
                    if ((lit && c == '\'') || (!lit && c == '"')) inStr = false;
                    continue;
                }
                if (c == '"' || c == '\'') { inStr = true; lit = c == '\''; sb.Append(c); continue; }
                if (c == '[') depth++;
                if (c == ']') depth--;
                if (c == ',' && depth == 0) { if (sb.ToString().Trim().Length > 0) r.Add(sb.ToString().Trim()); sb.Clear(); continue; }
                if (c == '#' && depth == 0) { while (i < inner.Length && inner[i] != '\n') i++; continue; }
                sb.Append(c);
            }
            if (sb.ToString().Trim().Length > 0) r.Add(sb.ToString().Trim());
            return r;
        }

        static bool TryString(string raw, out string s)
        {
            s = null;
            if (raw.Length >= 2 && raw[0] == '\'' && raw[^1] == '\'') { s = raw[1..^1]; return true; }
            if (raw.Length < 2 || raw[0] != '"' || raw[^1] != '"') return false;
            var sb = new StringBuilder();
            for (int i = 1; i < raw.Length - 1; i++)
            {
                var c = raw[i];
                if (c != '\\' || i + 1 >= raw.Length - 1) { sb.Append(c); continue; }
                var n = raw[++i];
                switch (n)
                {
                    case 'n': sb.Append('\n'); break;
                    case 'r': sb.Append('\r'); break;
                    case 't': sb.Append('\t'); break;
                    case 'b': sb.Append('\b'); break;
                    case 'f': sb.Append('\f'); break;
                    case '"': sb.Append('"'); break;
                    case '\\': sb.Append('\\'); break;
                    case 'u' when i + 4 < raw.Length: sb.Append((char)Convert.ToInt32(raw.Substring(i + 1, 4), 16)); i += 4; break;
                    default: sb.Append('\\').Append(n); break;
                }
            }
            s = sb.ToString();
            return true;
        }
    }
}
