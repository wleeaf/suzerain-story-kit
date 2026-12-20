using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using BepInEx.Configuration;
using Il2CppInterop.Runtime;
using Il2CppInterop.Runtime.Injection;
using UnityEngine;

namespace BepInEx.Unity.IL2CPP.Utils
{
    public static class MonoBehaviourExtensions
    {
        /// <summary>Starts a managed IEnumerator as a Unity coroutine on this behaviour.</summary>
        public static Coroutine StartCoroutine(this MonoBehaviour self, IEnumerator coroutine) =>
            self.StartCoroutine(new Collections.Il2CppManagedEnumerator(coroutine).Cast<Il2CppSystem.Collections.IEnumerator>());
    }
}

namespace BepInEx.Unity.IL2CPP.Utils.Collections
{
    public static class CollectionExtensions
    {
        public static Il2CppSystem.Collections.IEnumerator WrapToIl2Cpp(this IEnumerator self) => new Il2CppManagedEnumerator(self).Cast<Il2CppSystem.Collections.IEnumerator>();
        public static IEnumerator WrapToManaged(this Il2CppSystem.Collections.IEnumerator self) => new ManagedIl2CppEnumerator(self);
        public static Il2CppSystem.Collections.IEnumerable WrapToIl2Cpp(this IEnumerable self) => new Il2CppManagedEnumerable(self).Cast<Il2CppSystem.Collections.IEnumerable>();
        public static IEnumerable WrapToManaged(this Il2CppSystem.Collections.IEnumerable self) => new ManagedIl2CppEnumerable(self);
    }

    /// <summary>A managed IEnumerator seen from IL2CPP (so Unity can run it as a coroutine).</summary>
    public class Il2CppManagedEnumerator : Il2CppSystem.Object
    {
        readonly IEnumerator _enumerator;

        static Il2CppManagedEnumerator()
        {
            if (!ClassInjector.IsTypeRegisteredInIl2Cpp<Il2CppManagedEnumerator>())
                ClassInjector.RegisterTypeInIl2Cpp<Il2CppManagedEnumerator>(new RegisterTypeOptions { Interfaces = new[] { typeof(Il2CppSystem.Collections.IEnumerator) } });
        }

        public Il2CppManagedEnumerator(IntPtr ptr) : base(ptr) { }

        public Il2CppManagedEnumerator(IEnumerator enumerator) : base(ClassInjector.DerivedConstructorPointer<Il2CppManagedEnumerator>())
        {
            _enumerator = enumerator ?? throw new ArgumentNullException(nameof(enumerator));
            ClassInjector.DerivedConstructorBody(this);
        }

        public Il2CppSystem.Object Current => _enumerator.Current switch
        {
            null => null,
            IEnumerator nested => new Il2CppManagedEnumerator(nested),
            Il2CppSystem.Object o => o,
            var other => throw new NotSupportedException($"{other.GetType().FullName} can't be yielded to a Unity coroutine; yield null, an IEnumerator or a Unity object."),
        };

        public bool MoveNext() => _enumerator.MoveNext();
        public void Reset() => _enumerator.Reset();
    }

    public class Il2CppManagedEnumerable : Il2CppSystem.Object
    {
        readonly IEnumerable _enumerable;

        static Il2CppManagedEnumerable()
        {
            if (!ClassInjector.IsTypeRegisteredInIl2Cpp<Il2CppManagedEnumerable>())
                ClassInjector.RegisterTypeInIl2Cpp<Il2CppManagedEnumerable>(new RegisterTypeOptions { Interfaces = new[] { typeof(Il2CppSystem.Collections.IEnumerable) } });
        }

        public Il2CppManagedEnumerable(IntPtr ptr) : base(ptr) { }

        public Il2CppManagedEnumerable(IEnumerable enumerable) : base(ClassInjector.DerivedConstructorPointer<Il2CppManagedEnumerable>())
        {
            _enumerable = enumerable ?? throw new ArgumentNullException(nameof(enumerable));
            ClassInjector.DerivedConstructorBody(this);
        }

        public Il2CppSystem.Collections.IEnumerator GetEnumerator() => new Il2CppManagedEnumerator(_enumerable.GetEnumerator()).Cast<Il2CppSystem.Collections.IEnumerator>();
    }

    /// <summary>An IL2CPP IEnumerator seen from managed code.</summary>
    public class ManagedIl2CppEnumerator : IEnumerator
    {
        readonly Il2CppSystem.Collections.IEnumerator _enumerator;
        public ManagedIl2CppEnumerator(Il2CppSystem.Collections.IEnumerator enumerator) => _enumerator = enumerator ?? throw new ArgumentNullException(nameof(enumerator));
        public bool MoveNext() => _enumerator.MoveNext();
        public void Reset() => _enumerator.Reset();
        public object Current => _enumerator.Current;
    }

    public class ManagedIl2CppEnumerable : IEnumerable
    {
        readonly Il2CppSystem.Collections.IEnumerable _enumerable;
        public ManagedIl2CppEnumerable(Il2CppSystem.Collections.IEnumerable enumerable) => _enumerable = enumerable ?? throw new ArgumentNullException(nameof(enumerable));
        public IEnumerator GetEnumerator() => new ManagedIl2CppEnumerator(_enumerable.GetEnumerator());
    }
}

namespace BepInEx.Unity.IL2CPP.Configuration
{
    /// <summary>A key with optional modifier keys, as a setting ("F1 + LeftControl").</summary>
    public struct KeyboardShortcut
    {
        public static readonly KeyboardShortcut Empty = new();
        readonly KeyCode[] _allKeys;

        public KeyboardShortcut(KeyCode mainKey, params KeyCode[] modifiers) : this(new[] { mainKey }.Concat(modifiers ?? Array.Empty<KeyCode>()).ToArray())
        {
            if (mainKey == KeyCode.None && modifiers != null && modifiers.Any()) throw new ArgumentException("Can't set mainKey to KeyCode.None if there are any modifiers");
        }

        KeyboardShortcut(KeyCode[] keys) => _allKeys = SanitizeKeys(keys);

        static KeyCode[] SanitizeKeys(params KeyCode[] keys) =>
            keys == null || keys.Length == 0 || keys[0] == KeyCode.None ? new[] { KeyCode.None } : new[] { keys[0] }.Concat(keys.Skip(1).Distinct().Where(x => x != keys[0]).OrderBy(x => (int)x)).ToArray();

        public KeyCode MainKey => _allKeys != null && _allKeys.Length > 0 ? _allKeys[0] : KeyCode.None;
        public IEnumerable<KeyCode> Modifiers => _allKeys?.Skip(1) ?? Enumerable.Empty<KeyCode>();

        public static KeyboardShortcut Deserialize(string str)
        {
            try
            {
                var parts = str.Split(new[] { ' ', '+', ',', ';', '|' }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(x => (KeyCode)Enum.Parse(typeof(KeyCode), x)).ToArray();
                return new KeyboardShortcut(parts);
            }
            catch (SystemException e)
            {
                StoryKit.Foreign.ForeignHost.Log("BepInEx").Warning($"Failed to read keyboard shortcut from settings: {e.Message}");
                return Empty;
            }
        }

        public string Serialize() => _allKeys == null ? string.Empty : string.Join(" + ", _allKeys.Select(x => x.ToString()).ToArray());

        public bool IsDown()
        {
            var main = MainKey;
            if (main == KeyCode.None) return false;
            return UnityInput.Current.GetKeyDown(main.ToString()) && ModifierKeyTest();
        }

        public bool IsPressed()
        {
            var main = MainKey;
            if (main == KeyCode.None) return false;
            return UnityInput.Current.GetKey(main.ToString()) && ModifierKeyTest();
        }

        public bool IsUp()
        {
            var main = MainKey;
            if (main == KeyCode.None) return false;
            return UnityInput.Current.GetKeyUp(main.ToString()) && ModifierKeyTest();
        }

        static readonly KeyCode[] ModifierKeys =
        {
            KeyCode.LeftShift, KeyCode.RightShift, KeyCode.LeftControl, KeyCode.RightControl, KeyCode.LeftAlt, KeyCode.RightAlt,
            KeyCode.LeftCommand, KeyCode.RightCommand, KeyCode.LeftWindows, KeyCode.RightWindows, KeyCode.AltGr,
        };

        bool ModifierKeyTest()
        {
            var all = _allKeys;
            var main = MainKey;
            var input = UnityInput.Current;
            if (all.Skip(1).Any(k => !input.GetKey(k.ToString()))) return false;
            return ModifierKeys.Where(k => k != main && !all.Contains(k)).All(k => !input.GetKey(k.ToString()));
        }

        public override string ToString() => MainKey == KeyCode.None ? "Not set" : string.Join(" + ", _allKeys.Select(x => x.ToString()).ToArray());
        public override bool Equals(object obj) => obj is KeyboardShortcut s && MainKey == s.MainKey && Modifiers.SequenceEqual(s.Modifiers);
        public override int GetHashCode() => MainKey == KeyCode.None ? 0 : _allKeys.Aggregate(_allKeys.Length, (current, item) => unchecked(current * 31 + (int)item));

        internal static void RegisterConverter()
        {
            TomlTypeConverter.AddConverter(typeof(KeyboardShortcut), new TypeConverter
            {
                ConvertToString = (o, type) => ((KeyboardShortcut)o).Serialize(),
                ConvertToObject = (s, type) => Deserialize(s),
            });
        }
    }
}

namespace BepInEx
{
    public interface IInputSystem
    {
        bool GetKey(string name);
        bool GetKey(KeyCode key);
        bool GetKeyDown(string name);
        bool GetKeyDown(KeyCode key);
        bool GetKeyUp(string name);
        bool GetKeyUp(KeyCode key);
        bool GetMouseButton(int button);
        bool GetMouseButtonDown(int button);
        bool GetMouseButtonUp(int button);
        void ResetInputAxes();
        Vector3 mousePosition { get; }
        Vector2 mouseScrollDelta { get; }
        IEnumerable<KeyCode> SupportedKeyCodes { get; }
        bool mousePresent { get; }
        bool anyKey { get; }
        bool anyKeyDown { get; }
    }

    /// <summary>Unity's legacy Input, guarded: when the game doesn't have it, keys read as not pressed.</summary>
    public class UnityInput
    {
        public UnityInput() { }
        public static IInputSystem Current { get; } = new Legacy();

        public bool LegacyInputSystemAvailable
        {
            get
            {
                try { _ = Input.anyKey; return true; }
                catch { return false; }
            }
        }

        sealed class Legacy : IInputSystem
        {
            static bool Safe(Func<bool> f)
            {
                try { return f(); } catch { return false; }
            }

            static KeyCode Key(string name) => Enum.TryParse<KeyCode>(name, true, out var k) ? k : KeyCode.None;
            public bool GetKey(string name) => GetKey(Key(name));
            public bool GetKey(KeyCode key) => Safe(() => Input.GetKey(key));
            public bool GetKeyDown(string name) => GetKeyDown(Key(name));
            public bool GetKeyDown(KeyCode key) => Safe(() => Input.GetKeyDown(key));
            public bool GetKeyUp(KeyCode key) => false;
            public Vector3 mousePosition { get { try { return Input.mousePosition; } catch { return default; } } }
            public Vector2 mouseScrollDelta { get { try { return Input.mouseScrollDelta; } catch { return default; } } }
            public IEnumerable<KeyCode> SupportedKeyCodes => (KeyCode[])Enum.GetValues(typeof(KeyCode));
            // The game's build of Unity strips Input.GetKeyUp and ResetInputAxes.
            public bool GetKeyUp(string name) => false;
            public bool GetMouseButton(int button) => Safe(() => Input.GetMouseButton(button));
            public bool GetMouseButtonDown(int button) => Safe(() => Input.GetMouseButtonDown(button));
            public bool GetMouseButtonUp(int button) => Safe(() => Input.GetMouseButtonUp(button));
            public void ResetInputAxes() { }
            public bool mousePresent => Safe(() => Input.mousePresent);
            public bool anyKey => Safe(() => Input.anyKey);
            public bool anyKeyDown => Safe(() => Input.anyKeyDown);
        }
    }
}
