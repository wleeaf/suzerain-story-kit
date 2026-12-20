// Test only (see MelonStub.csproj).
namespace MelonLoader
{
    [AttributeUsage(AttributeTargets.Assembly)]
    public sealed class MelonInfoAttribute : Attribute
    {
        public Type SystemType { get; }
        public string Name { get; }
        public string Version { get; }
        public string Author { get; }
        public MelonInfoAttribute(Type type, string name, string version, string author, string downloadLink = null) { SystemType = type; Name = name; Version = version; Author = author; }
    }

    [AttributeUsage(AttributeTargets.Assembly, AllowMultiple = true)]
    public sealed class MelonGameAttribute : Attribute { public MelonGameAttribute(string developer = null, string name = null) { } }

    public class MelonLogger
    {
        public static void Msg(string txt) => Console.WriteLine("[melon] " + txt);
        public static void Warning(string txt) => Console.WriteLine("[melon] WARN " + txt);
        public static void Error(string txt) => Console.WriteLine("[melon] ERROR " + txt);
        public class Instance
        {
            readonly string _name;
            public Instance(string name) { _name = name; }
            public void Msg(string txt) => Console.WriteLine($"[{_name}] {txt}");
            public void Warning(string txt) => Console.WriteLine($"[{_name}] WARN {txt}");
            public void Error(string txt) => Console.WriteLine($"[{_name}] ERROR {txt}");
        }
    }

    public abstract class MelonBase
    {
        public MelonLogger.Instance LoggerInstance { get; internal set; } = new("melon");
        public virtual void OnInitializeMelon() { }
        public virtual void OnLateInitializeMelon() { }
        public virtual void OnDeinitializeMelon() { }
    }

    public abstract class MelonMod : MelonBase { }

    public class MelonPreferences
    {
        public static MelonPreferences_Category CreateCategory(string identifier) => new();
        public static MelonPreferences_Category CreateCategory(string identifier, string display_name) => new();
        public static void Save() { }
    }

    public class MelonPreferences_Category
    {
        public MelonPreferences_Entry<T> CreateEntry<T>(string identifier, T default_value, string display_name = null, string description = null, bool is_hidden = false, bool dont_save_default = false, Preferences.ValueValidator validator = null)
            => new() { Value = default_value };
        public MelonPreferences_Entry<T> CreateEntry<T>(string identifier, T default_value, string display_name, string description, bool is_hidden, bool dont_save_default, Preferences.ValueValidator validator, string oldIdentifier)
            => new() { Value = default_value };
    }

    public class MelonPreferences_Entry<T> { public T Value { get; set; } }
}

namespace MelonLoader.Preferences
{
    public abstract class ValueValidator { }
}

namespace MelonLoader.Utils
{
    public static class MelonEnvironment { public static string UserLibsDirectory => AppContext.BaseDirectory; }
}
