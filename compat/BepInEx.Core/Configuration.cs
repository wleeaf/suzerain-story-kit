using System;
using System.Collections;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using BepInEx.Logging;

namespace BepInEx.Configuration
{
    /// <summary>A setting's section and key.</summary>
    public class ConfigDefinition : IEquatable<ConfigDefinition>
    {
        static readonly char[] Invalid = { '=', '\n', '\t', '\\', '"', '\'', '[', ']' };

        public ConfigDefinition(string section, string key)
        {
            Check(section, nameof(section));
            Check(key, nameof(key));
            Section = section;
            Key = key;
        }

        [Obsolete("description argument is no longer used, put it in a ConfigDescription instead")]
        public ConfigDefinition(string section, string key, string description) : this(section, key) { }

        static void Check(string s, string name)
        {
            if (s == null) throw new ArgumentNullException(name);
            if (s != s.Trim()) throw new ArgumentException("Cannot use whitespace characters at start or end of section and key names", name);
            if (s.IndexOfAny(Invalid) >= 0) throw new ArgumentException("Cannot use any of the following characters in section and key names: = \\n \\t \\ \" ' [ ]", name);
        }

        public string Section { get; }
        public string Key { get; }
        public bool Equals(ConfigDefinition other) => other is not null && string.Equals(Key, other.Key) && string.Equals(Section, other.Section);
        public override bool Equals(object obj) => obj is ConfigDefinition d && Equals(d);
        public override int GetHashCode() => HashCode.Combine(Key, Section);
        public static bool operator ==(ConfigDefinition left, ConfigDefinition right) => Equals(left, right);
        public static bool operator !=(ConfigDefinition left, ConfigDefinition right) => !Equals(left, right);
        public override string ToString() => Section + "." + Key;
    }

    public class ConfigDescription
    {
        public ConfigDescription(string description, AcceptableValueBase acceptableValues = null, params object[] tags)
        {
            AcceptableValues = acceptableValues;
            Tags = tags;
            Description = description ?? throw new ArgumentNullException(nameof(description));
        }

        public string Description { get; }
        public AcceptableValueBase AcceptableValues { get; }
        public object[] Tags { get; }
        public static ConfigDescription Empty { get; } = new("");
    }

    public abstract class AcceptableValueBase
    {
        protected AcceptableValueBase(Type valueType) => ValueType = valueType;
        public Type ValueType { get; }
        public abstract object Clamp(object value);
        public abstract bool IsValid(object value);
        public abstract string ToDescriptionString();
    }

    public class AcceptableValueList<T> : AcceptableValueBase where T : IEquatable<T>
    {
        public AcceptableValueList(params T[] acceptableValues) : base(typeof(T))
        {
            if (acceptableValues == null) throw new ArgumentNullException(nameof(acceptableValues));
            if (acceptableValues.Length == 0) throw new ArgumentException("At least one acceptable value is needed", nameof(acceptableValues));
            AcceptableValues = acceptableValues;
        }

        public virtual T[] AcceptableValues { get; }
        public override object Clamp(object value) => IsValid(value) ? value : AcceptableValues[0];
        public override bool IsValid(object value) => value is T v && AcceptableValues.Any(x => x.Equals(v));
        public override string ToDescriptionString() => "# Acceptable values: " + string.Join(", ", AcceptableValues.Select(x => x.ToString()).ToArray());
    }

    public class AcceptableValueRange<T> : AcceptableValueBase where T : IComparable
    {
        public AcceptableValueRange(T minValue, T maxValue) : base(typeof(T))
        {
            if (maxValue == null) throw new ArgumentNullException(nameof(maxValue));
            if (minValue == null) throw new ArgumentNullException(nameof(minValue));
            if (minValue.CompareTo(maxValue) >= 0) throw new ArgumentException($"{nameof(minValue)} has to be lower than {nameof(maxValue)}");
            MinValue = minValue;
            MaxValue = maxValue;
        }

        public virtual T MinValue { get; }
        public virtual T MaxValue { get; }

        public override object Clamp(object value)
        {
            if (MinValue.CompareTo(value) > 0) return MinValue;
            if (MaxValue.CompareTo(value) < 0) return MaxValue;
            return value;
        }

        public override bool IsValid(object value) => MinValue.CompareTo(value) <= 0 && MaxValue.CompareTo(value) >= 0;
        public override string ToDescriptionString() => $"# Acceptable value range: From {MinValue} to {MaxValue}";
    }

    public sealed class SettingChangedEventArgs : EventArgs
    {
        public SettingChangedEventArgs(ConfigEntryBase changedSetting) => ChangedSetting = changedSetting;
        public ConfigEntryBase ChangedSetting { get; }
    }

    public abstract class ConfigEntryBase
    {
        protected internal ConfigEntryBase(ConfigFile configFile, ConfigDefinition definition, Type settingType, object defaultValue, ConfigDescription configDescription)
        {
            ConfigFile = configFile ?? throw new ArgumentNullException(nameof(configFile));
            Definition = definition ?? throw new ArgumentNullException(nameof(definition));
            SettingType = settingType ?? throw new ArgumentNullException(nameof(settingType));
            Description = configDescription ?? ConfigDescription.Empty;
            if (Description.AcceptableValues != null && !SettingType.IsAssignableFrom(Description.AcceptableValues.ValueType))
                throw new ArgumentException("configDescription.AcceptableValues is for a different type than the type of this setting");
            DefaultValue = defaultValue;
        }

        public ConfigFile ConfigFile { get; }
        public ConfigDefinition Definition { get; }
        public ConfigDescription Description { get; }
        public Type SettingType { get; }
        public object DefaultValue { get; }
        public abstract object BoxedValue { get; set; }

        public string GetSerializedValue() => TomlTypeConverter.ConvertToString(BoxedValue, SettingType);

        public void SetSerializedValue(string value)
        {
            try { BoxedValue = TomlTypeConverter.ConvertToValue(value, SettingType); }
            catch (Exception e)
            {
                ConfigFile.Log(LogLevel.Warning, $"Config value of setting \"{Definition}\" could not be parsed and will be ignored. Reason: {e.Message}; Value: {value}");
            }
        }

        protected T ClampValue<T>(T value)
        {
            if (Description.AcceptableValues != null) return (T)Description.AcceptableValues.Clamp(value);
            return value;
        }

        protected void OnSettingChanged(object sender) => ConfigFile.OnSettingChanged(sender, this);

        public void WriteDescription(StreamWriter writer)
        {
            foreach (var line in DescriptionLines()) writer.WriteLine(line);
        }

        internal IEnumerable<string> DescriptionLines()
        {
            if (!string.IsNullOrEmpty(Description.Description)) yield return "## " + Description.Description.Replace("\n", "\n## ");
            yield return "# Setting type: " + SettingType.Name;
            yield return "# Default value: " + TomlTypeConverter.ConvertToString(DefaultValue, SettingType);
            if (Description.AcceptableValues != null) yield return Description.AcceptableValues.ToDescriptionString();
            else if (SettingType.IsEnum)
            {
                yield return "# Acceptable values: " + string.Join(", ", Enum.GetNames(SettingType));
                if (SettingType.GetCustomAttributes(typeof(FlagsAttribute), true).Any())
                    yield return "# Multiple values can be set at the same time by separating them with , (e.g. Debug, Warning)";
            }
        }
    }

    public sealed class ConfigEntry<T> : ConfigEntryBase
    {
        T _value;

        internal ConfigEntry(ConfigFile configFile, ConfigDefinition definition, T defaultValue, ConfigDescription configDescription)
            : base(configFile, definition, typeof(T), defaultValue, configDescription)
        {
            configFile.SettingChanged += (sender, args) =>
            {
                if (args.ChangedSetting == this) SettingChanged?.Invoke(sender, args);
            };
            _value = defaultValue;
            Value = defaultValue;
        }

        public event EventHandler SettingChanged;

        public T Value
        {
            get => _value;
            set
            {
                value = ClampValue(value);
                if (Equals(_value, value)) return;
                _value = value;
                OnSettingChanged(this);
            }
        }

        public override object BoxedValue { get => Value; set => Value = (T)value; }
    }

    [Obsolete("Use ConfigFile from new Bind overloads instead")]
    public sealed class ConfigWrapper<T>
    {
        internal ConfigWrapper(ConfigEntry<T> configEntry)
        {
            ConfigEntry = configEntry ?? throw new ArgumentNullException(nameof(configEntry));
            configEntry.ConfigFile.SettingChanged += (sender, args) =>
            {
                if (args.ChangedSetting == configEntry) SettingChanged?.Invoke(sender, args);
            };
        }

        public ConfigEntry<T> ConfigEntry { get; }
        public ConfigDefinition Definition => ConfigEntry.Definition;
        public ConfigFile ConfigFile => ConfigEntry.ConfigFile;
        public event EventHandler SettingChanged;
        public T Value { get => ConfigEntry.Value; set => ConfigEntry.Value = value; }
    }

    /// <summary>
    /// A BepInEx .cfg file: [Section] blocks of "Key = value" lines, each with "## description" and "# Setting type"
    /// comments. Settings the file has but no plugin bound yet are kept and written back.
    /// </summary>
    public class ConfigFile : IDictionary<ConfigDefinition, ConfigEntryBase>
    {
        readonly BepInPlugin _owner;
        readonly object _ioLock = new();
        bool _disableSaving;

        public ConfigFile(string configPath, bool saveOnInit) : this(configPath, saveOnInit, null) { }

        public ConfigFile(string configPath, bool saveOnInit, BepInPlugin ownerMetadata)
        {
            _owner = ownerMetadata;
            if (configPath == null) throw new ArgumentNullException(nameof(configPath));
            configPath = Path.GetFullPath(configPath);
            ConfigFilePath = configPath;
            if (File.Exists(ConfigFilePath)) Reload();
            else if (saveOnInit) Save();
        }

        static ConfigFile _core;
        public static ConfigFile CoreConfig => _core ??= new(Path.Combine(StoryKit.Foreign.ForeignHost.StoryMods ?? "", "BepInEx", "config", "BepInEx.cfg"), false);

        protected Dictionary<ConfigDefinition, ConfigEntryBase> Entries { get; } = new();
        Dictionary<ConfigDefinition, string> OrphanedEntries { get; } = new();

        public ReadOnlyCollection<ConfigDefinition> ConfigDefinitions { get { lock (_ioLock) return Entries.Keys.ToList().AsReadOnly(); } }
        public string ConfigFilePath { get; }
        public bool SaveOnConfigSet { get; set; } = true;
        public bool GenerateSettingDescriptions { get; set; } = true;

        public event EventHandler ConfigReloaded;
        public event EventHandler<SettingChangedEventArgs> SettingChanged;

        internal void Log(LogLevel level, string text) => StoryKit.Foreign.ForeignHost.Log("BepInEx").Warning(text);

        public ConfigEntryBase this[ConfigDefinition key] { get { lock (_ioLock) return Entries[key]; } }
        public ConfigEntryBase this[string section, string key] => this[new ConfigDefinition(section, key)];

        ConfigEntryBase IDictionary<ConfigDefinition, ConfigEntryBase>.this[ConfigDefinition key]
        {
            get => this[key];
            set => throw new InvalidOperationException("Directly setting a config entry is not supported");
        }

        public IEnumerator<KeyValuePair<ConfigDefinition, ConfigEntryBase>> GetEnumerator() { lock (_ioLock) return Entries.ToList().GetEnumerator(); }
        IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();
        void ICollection<KeyValuePair<ConfigDefinition, ConfigEntryBase>>.Add(KeyValuePair<ConfigDefinition, ConfigEntryBase> item) { lock (_ioLock) Entries.Add(item.Key, item.Value); }
        public bool Contains(KeyValuePair<ConfigDefinition, ConfigEntryBase> item) { lock (_ioLock) return ((ICollection<KeyValuePair<ConfigDefinition, ConfigEntryBase>>)Entries).Contains(item); }
        void ICollection<KeyValuePair<ConfigDefinition, ConfigEntryBase>>.CopyTo(KeyValuePair<ConfigDefinition, ConfigEntryBase>[] array, int arrayIndex) { lock (_ioLock) ((ICollection<KeyValuePair<ConfigDefinition, ConfigEntryBase>>)Entries).CopyTo(array, arrayIndex); }
        bool ICollection<KeyValuePair<ConfigDefinition, ConfigEntryBase>>.Remove(KeyValuePair<ConfigDefinition, ConfigEntryBase> item) { lock (_ioLock) return Entries.Remove(item.Key); }
        public int Count { get { lock (_ioLock) return Entries.Count; } }
        public bool IsReadOnly => false;
        public bool ContainsKey(ConfigDefinition key) { lock (_ioLock) return Entries.ContainsKey(key); }
        public void Add(ConfigDefinition key, ConfigEntryBase value) => throw new InvalidOperationException("Directly adding a config entry is not supported");
        public bool Remove(ConfigDefinition key) { lock (_ioLock) return Entries.Remove(key); }
        public void Clear() { lock (_ioLock) Entries.Clear(); }
        bool IDictionary<ConfigDefinition, ConfigEntryBase>.TryGetValue(ConfigDefinition key, out ConfigEntryBase value) { lock (_ioLock) return Entries.TryGetValue(key, out value); }
        public ICollection<ConfigDefinition> Keys { get { lock (_ioLock) return Entries.Keys.ToArray(); } }
        public ICollection<ConfigEntryBase> Values { get { lock (_ioLock) return Entries.Values.ToArray(); } }

        [Obsolete("Use Values instead")]
        public ConfigEntryBase[] GetConfigEntries() { lock (_ioLock) return Entries.Values.ToArray(); }

        /// <summary>Reads the file again; bound settings take the file's values.</summary>
        public void Reload()
        {
            lock (_ioLock)
            {
                OrphanedEntries.Clear();
                string section = string.Empty;
                foreach (var raw in File.ReadAllLines(ConfigFilePath))
                {
                    var line = raw.Trim();
                    if (line.StartsWith("#")) continue;
                    if (line.StartsWith("[") && line.EndsWith("]")) { section = line[1..^1]; continue; }
                    var split = line.Split(new[] { '=' }, 2);
                    if (split.Length != 2) continue;
                    var key = split[0].Trim();
                    var value = split[1].Trim();
                    ConfigDefinition def;
                    try { def = new ConfigDefinition(section, key); }
                    catch { continue; }
                    if (Entries.TryGetValue(def, out var entry)) entry.SetSerializedValue(value);
                    else OrphanedEntries[def] = value;
                }
            }
            ConfigReloaded?.Invoke(this, EventArgs.Empty);
        }

        /// <summary>Writes every setting (bound or only in the file) back, sections in name order.</summary>
        public void Save()
        {
            lock (_ioLock)
            {
                var dir = Path.GetDirectoryName(ConfigFilePath);
                if (dir != null) Directory.CreateDirectory(dir);
                var nl = Environment.NewLine;
                var sb = new StringBuilder();
                if (_owner != null)
                {
                    sb.Append("## Settings file was created by plugin ").Append(_owner.Name).Append(" v").Append(_owner.Version).Append(nl);
                    sb.Append("## Plugin GUID: ").Append(_owner.GUID).Append(nl);
                    sb.Append(nl);
                }
                var all = Entries.Select(x => new { x.Key, entry = x.Value, value = (string)null })
                    .Concat(OrphanedEntries.Select(x => new { x.Key, entry = (ConfigEntryBase)null, value = x.Value }));
                foreach (var section in all.GroupBy(x => x.Key.Section).OrderBy(x => x.Key))
                {
                    sb.Append('[').Append(section.Key).Append(']').Append(nl);
                    foreach (var e in section)
                    {
                        sb.Append(nl);
                        if (e.entry != null && GenerateSettingDescriptions)
                            foreach (var d in e.entry.DescriptionLines()) sb.Append(d).Append(nl);
                        sb.Append(e.Key.Key).Append(" = ").Append(e.entry?.GetSerializedValue() ?? e.value).Append(nl);
                    }
                    sb.Append(nl);
                }
                var text = sb.ToString();
                try
                {
                    if (File.Exists(ConfigFilePath) && File.ReadAllText(ConfigFilePath) == text) return;
                    var tmp = ConfigFilePath + ".tmp";
                    File.WriteAllText(tmp, text, Utility.UTF8NoBom);
                    File.Move(tmp, ConfigFilePath, true);
                }
                catch (Exception e)
                {
                    StoryKit.Foreign.ForeignHost.Log("BepInEx").Warning($"Couldn't save {StoryKit.Foreign.ForeignHost.Relative(ConfigFilePath)}: {e.Message}");
                }
            }
        }

        [Obsolete("Use Bind instead")]
        public ConfigEntry<T> GetSetting<T>(ConfigDefinition configDefinition) { TryGetEntry<T>(configDefinition, out var e); return e; }
        [Obsolete("Use Bind instead")]
        public ConfigEntry<T> GetSetting<T>(string section, string key) => GetSetting<T>(new ConfigDefinition(section, key));

        public bool TryGetEntry<T>(ConfigDefinition configDefinition, out ConfigEntry<T> entry)
        {
            lock (_ioLock)
            {
                if (Entries.TryGetValue(configDefinition, out var raw)) { entry = (ConfigEntry<T>)raw; return true; }
                entry = null;
                return false;
            }
        }

        public bool TryGetEntry<T>(string section, string key, out ConfigEntry<T> entry) => TryGetEntry(new ConfigDefinition(section, key), out entry);

        public ConfigEntry<T> Bind<T>(ConfigDefinition configDefinition, T defaultValue, ConfigDescription configDescription = null)
        {
            if (!TomlTypeConverter.CanConvert(typeof(T)))
                throw new ArgumentException($"Type {typeof(T)} is not supported by the config system. Supported types: {string.Join(", ", TomlTypeConverter.GetSupportedTypes().Select(x => x.Name).ToArray())}");
            lock (_ioLock)
            {
                if (Entries.TryGetValue(configDefinition, out var existing)) return (ConfigEntry<T>)existing;
                var entry = new ConfigEntry<T>(this, configDefinition, defaultValue, configDescription);
                Entries[configDefinition] = entry;
                if (OrphanedEntries.TryGetValue(configDefinition, out var homeless))
                {
                    _disableSaving = true;
                    try { entry.SetSerializedValue(homeless); }
                    finally { _disableSaving = false; }
                    OrphanedEntries.Remove(configDefinition);
                }
                if (SaveOnConfigSet) Save();
                return entry;
            }
        }

        public ConfigEntry<T> Bind<T>(string section, string key, T defaultValue, ConfigDescription configDescription = null) =>
            Bind(new ConfigDefinition(section, key), defaultValue, configDescription);

        public ConfigEntry<T> Bind<T>(string section, string key, T defaultValue, string description) =>
            Bind(new ConfigDefinition(section, key), defaultValue, new ConfigDescription(description));

        [Obsolete("Use Bind instead")]
        public ConfigEntry<T> AddSetting<T>(ConfigDefinition configDefinition, T defaultValue, ConfigDescription configDescription = null) => Bind(configDefinition, defaultValue, configDescription);
        [Obsolete("Use Bind instead")]
        public ConfigEntry<T> AddSetting<T>(string section, string key, T defaultValue, ConfigDescription configDescription = null) => Bind(section, key, defaultValue, configDescription);
        [Obsolete("Use Bind instead")]
        public ConfigEntry<T> AddSetting<T>(string section, string key, T defaultValue, string description) => Bind(section, key, defaultValue, description);
        [Obsolete("Use Bind instead")]
        public ConfigWrapper<T> Wrap<T>(string section, string key, string description = null, T defaultValue = default) =>
            new(Bind(section, key, defaultValue, string.IsNullOrEmpty(description) ? null : new ConfigDescription(description)));
        [Obsolete("Use Bind instead")]
        public ConfigWrapper<T> Wrap<T>(ConfigDefinition configDefinition, T defaultValue = default) => new(Bind(configDefinition, defaultValue));

        internal void OnSettingChanged(object sender, ConfigEntryBase changedEntryBase)
        {
            if (changedEntryBase == null) throw new ArgumentNullException(nameof(changedEntryBase));
            if (SaveOnConfigSet && !_disableSaving) Save();
            var handler = SettingChanged;
            if (handler == null) return;
            var args = new SettingChangedEventArgs(changedEntryBase);
            foreach (var d in handler.GetInvocationList().Cast<EventHandler<SettingChangedEventArgs>>())
            {
                try { d(sender, args); }
                catch (Exception e) { StoryKit.Foreign.ForeignHost.Log("BepInEx").Error($"Setting {changedEntryBase.Definition} changed: {e.Message}"); }
            }
        }
    }

    public class TypeConverter
    {
        public TypeConverter() { }
        public Func<object, Type, string> ConvertToString { get; set; }
        public Func<string, Type, object> ConvertToObject { get; set; }
    }

    /// <summary>How setting values are written in a .cfg: strings escaped as BepInEx does (quotes around one are
    /// part of it), numbers in invariant culture, bools as
    /// true/false, enums by name.</summary>
    public static class TomlTypeConverter
    {
        static readonly Dictionary<Type, TypeConverter> Converters = new()
        {
            [typeof(string)] = new TypeConverter
            {
                ConvertToString = (obj, type) => Escape((string)obj),
                // A Windows path written by hand with single backslashes (C:\Users\me, quoted or not) is taken as it is.
                ConvertToObject = (str, type) => BarePath.IsMatch(str) ? str : Unescape(str),
            },
            [typeof(bool)] = new TypeConverter
            {
                ConvertToString = (obj, type) => obj.ToString().ToLowerInvariant(),
                ConvertToObject = (str, type) => bool.Parse(str),
            },
            [typeof(byte)] = Numeric(s => byte.Parse(s, CultureInfo.InvariantCulture)),
            [typeof(sbyte)] = Numeric(s => sbyte.Parse(s, CultureInfo.InvariantCulture)),
            [typeof(short)] = Numeric(s => short.Parse(s, CultureInfo.InvariantCulture)),
            [typeof(ushort)] = Numeric(s => ushort.Parse(s, CultureInfo.InvariantCulture)),
            [typeof(int)] = Numeric(s => int.Parse(s, CultureInfo.InvariantCulture)),
            [typeof(uint)] = Numeric(s => uint.Parse(s, CultureInfo.InvariantCulture)),
            [typeof(long)] = Numeric(s => long.Parse(s, CultureInfo.InvariantCulture)),
            [typeof(ulong)] = Numeric(s => ulong.Parse(s, CultureInfo.InvariantCulture)),
            [typeof(float)] = Numeric(s => float.Parse(s, NumberStyles.Float, CultureInfo.InvariantCulture)),
            [typeof(double)] = Numeric(s => double.Parse(s, NumberStyles.Float, CultureInfo.InvariantCulture)),
            [typeof(decimal)] = Numeric(s => decimal.Parse(s, NumberStyles.Float, CultureInfo.InvariantCulture)),
            [typeof(Enum)] = new TypeConverter
            {
                ConvertToString = (obj, type) => obj.ToString(),
                ConvertToObject = (str, type) => Enum.Parse(type, str, true),
            },
        };

        /// <summary>A drive and one backslash, with no doubled backslash later on (then it is escaped after all).</summary>
        static readonly System.Text.RegularExpressions.Regex BarePath = new(@"^""?\w:\\(?!\\)(?!.+\\\\)");

        static TypeConverter Numeric(Func<string, object> parse) => new()
        {
            ConvertToString = (obj, type) => ((IFormattable)obj).ToString(null, CultureInfo.InvariantCulture),
            ConvertToObject = (str, type) => parse(str),
        };

        public static string ConvertToString(object value, Type valueType)
        {
            var conv = GetConverter(valueType) ?? throw new InvalidOperationException($"Cannot convert from type {valueType}");
            return conv.ConvertToString(value, valueType);
        }

        public static T ConvertToValue<T>(string value) => (T)ConvertToValue(value, typeof(T));

        public static object ConvertToValue(string value, Type valueType)
        {
            var conv = GetConverter(valueType) ?? throw new InvalidOperationException($"Cannot convert to type {valueType.Name}");
            return conv.ConvertToObject(value, valueType);
        }

        public static TypeConverter GetConverter(Type valueType)
        {
            if (valueType == null) throw new ArgumentNullException(nameof(valueType));
            lock (Converters)
            {
                if (valueType.IsEnum) return Converters[typeof(Enum)];
                return Converters.TryGetValue(valueType, out var c) ? c : null;
            }
        }

        public static bool AddConverter(Type type, TypeConverter converter)
        {
            if (type == null) throw new ArgumentNullException(nameof(type));
            if (converter == null) throw new ArgumentNullException(nameof(converter));
            lock (Converters)
            {
                if (Converters.ContainsKey(type)) return false;
                Converters.Add(type, converter);
                return true;
            }
        }

        public static bool CanConvert(Type type) => GetConverter(type) != null;
        public static IEnumerable<Type> GetSupportedTypes() { lock (Converters) return Converters.Keys.ToArray(); }

        static string Escape(string s)
        {
            if (string.IsNullOrEmpty(s)) return string.Empty;
            var sb = new StringBuilder(s.Length + 2);
            foreach (var c in s)
            {
                switch (c)
                {
                    case '\0': sb.Append(@"\0"); break;
                    case '\a': sb.Append(@"\a"); break;
                    case '\b': sb.Append(@"\b"); break;
                    case '\t': sb.Append(@"\t"); break;
                    case '\n': sb.Append(@"\n"); break;
                    case '\v': sb.Append(@"\v"); break;
                    case '\f': sb.Append(@"\f"); break;
                    case '\r': sb.Append(@"\r"); break;
                    case '\'': sb.Append(@"\'"); break;
                    case '\\': sb.Append(@"\\"); break;
                    case '\"': sb.Append(@"\"""); break;
                    default: sb.Append(c); break;
                }
            }
            return sb.ToString();
        }

        static string Unescape(string s)
        {
            if (string.IsNullOrEmpty(s)) return string.Empty;
            var sb = new StringBuilder(s.Length);
            for (int i = 0; i < s.Length; i++)
            {
                var c = s[i];
                if (c != '\\' || i + 1 >= s.Length) { sb.Append(c); continue; }
                var n = s[++i];
                switch (n)
                {
                    case '0': sb.Append('\0'); break;
                    case 'a': sb.Append('\a'); break;
                    case 'b': sb.Append('\b'); break;
                    case 't': sb.Append('\t'); break;
                    case 'n': sb.Append('\n'); break;
                    case 'v': sb.Append('\v'); break;
                    case 'f': sb.Append('\f'); break;
                    case 'r': sb.Append('\r'); break;
                    case '\'' or '"' or '\\': sb.Append(n); break;
                    default: sb.Append('\\').Append(n); break;   // no escape (a pattern like \d+): both characters stay
                }
            }
            return sb.ToString();
        }
    }
}
