using System;
using System.Reflection;
using System.Runtime.CompilerServices;
using MelonLoader.Logging;
using StoryKit.Foreign;

namespace MelonLoader.Logging
{
    /// <summary>A colour as MelonLoader's log takes it. KitLoader.log is plain text, so colours are kept, not shown.</summary>
    public readonly struct ColorARGB : IEquatable<ColorARGB>
    {
        readonly uint _argb;
        ColorARGB(uint argb) => _argb = argb;
        public byte A => (byte)(_argb >> 24);
        public byte R => (byte)(_argb >> 16);
        public byte G => (byte)(_argb >> 8);
        public byte B => (byte)_argb;
        public static ColorARGB FromArgb(uint argb) => new(argb);
        public static ColorARGB FromArgb(byte alpha, byte red, byte green, byte blue) => new(((uint)alpha << 24) | ((uint)red << 16) | ((uint)green << 8) | blue);
        public static ColorARGB FromArgb(byte alpha, ColorARGB baseColor) => FromArgb(alpha, baseColor.R, baseColor.G, baseColor.B);
        public static ColorARGB FromArgb(byte red, byte green, byte blue) => FromArgb(255, red, green, blue);
        public static bool operator ==(ColorARGB left, ColorARGB right) => left._argb == right._argb;
        public static bool operator !=(ColorARGB left, ColorARGB right) => left._argb != right._argb;
        public override bool Equals(object obj) => obj is ColorARGB c && c._argb == _argb;
        public bool Equals(ColorARGB other) => other._argb == _argb;
        public override int GetHashCode() => (int)_argb;
        public static ColorARGB Transparent => FromArgb(0x00FFFFFF);
        public static ColorARGB Black => FromArgb(0xFF000000);
        public static ColorARGB White => FromArgb(0xFFFFFFFF);
        public static ColorARGB Red => FromArgb(0xFFFF0000);
        public static ColorARGB Green => FromArgb(0xFF008000);
        public static ColorARGB Lime => FromArgb(0xFF00FF00);
        public static ColorARGB Blue => FromArgb(0xFF0000FF);
        public static ColorARGB Yellow => FromArgb(0xFFFFFF00);
        public static ColorARGB Cyan => FromArgb(0xFF00FFFF);
        public static ColorARGB Magenta => FromArgb(0xFFFF00FF);
        public static ColorARGB Gray => FromArgb(0xFF808080);
        public static ColorARGB DarkGray => FromArgb(0xFFA9A9A9);
        public static ColorARGB LightGray => FromArgb(0xFFD3D3D3);
        public static ColorARGB Orange => FromArgb(0xFFFFA500);
        public static ColorARGB Purple => FromArgb(0xFF800080);
        public static ColorARGB Pink => FromArgb(0xFFFFC0CB);
        public static ColorARGB Brown => FromArgb(0xFFA52A2A);
        public static ColorARGB Gold => FromArgb(0xFFFFD700);
        public static ColorARGB DarkRed => FromArgb(0xFF8B0000);
        public static ColorARGB DarkGreen => FromArgb(0xFF006400);
        public static ColorARGB DarkBlue => FromArgb(0xFF00008B);
        public static ColorARGB DarkCyan => FromArgb(0xFF008B8B);
        public static ColorARGB DarkMagenta => FromArgb(0xFF8B008B);
        public static ColorARGB DarkOrange => FromArgb(0xFFFF8C00);
        public static ColorARGB LightBlue => FromArgb(0xFFADD8E6);
        public static ColorARGB LightGreen => FromArgb(0xFF90EE90);
        public static ColorARGB HotPink => FromArgb(0xFFFF69B4);
        public static ColorARGB DodgerBlue => FromArgb(0xFF1E90FF);
        public static ColorARGB Crimson => FromArgb(0xFFDC143C);
        public static ColorARGB Turquoise => FromArgb(0xFF40E0D0);
        public static ColorARGB Violet => FromArgb(0xFFEE82EE);
        public static ColorARGB Silver => FromArgb(0xFFC0C0C0);
        public static ColorARGB Navy => FromArgb(0xFF000080);
        public static ColorARGB Olive => FromArgb(0xFF808000);
        public static ColorARGB Teal => FromArgb(0xFF008080);
        public static ColorARGB Maroon => FromArgb(0xFF800000);
        public static ColorARGB Coral => FromArgb(0xFFFF7F50);
        public static ColorARGB Salmon => FromArgb(0xFFFA8072);
        public static ColorARGB SkyBlue => FromArgb(0xFF87CEEB);
        public static ColorARGB GreenYellow => FromArgb(0xFFADFF2F);
        public static ColorARGB YellowGreen => FromArgb(0xFF9ACD32);
        public static ColorARGB Beige => FromArgb(0xFFF5F5DC);
        public static ColorARGB Ivory => FromArgb(0xFFFFFFF0);
        public static ColorARGB Khaki => FromArgb(0xFFF0E68C);
        public static ColorARGB Lavender => FromArgb(0xFFE6E6FA);
        public static ColorARGB Indigo => FromArgb(0xFF4B0082);
        public static ColorARGB Chocolate => FromArgb(0xFFD2691E);
        public static ColorARGB Tomato => FromArgb(0xFFFF6347);
        public static ColorARGB OrangeRed => FromArgb(0xFFFF4500);
        public static ColorARGB SteelBlue => FromArgb(0xFF4682B4);
        public static ColorARGB SlateGray => FromArgb(0xFF708090);
        public static ColorARGB RoyalBlue => FromArgb(0xFF4169E1);
        public static ColorARGB SeaGreen => FromArgb(0xFF2E8B57);
        public static ColorARGB ForestGreen => FromArgb(0xFF228B22);
        public static ColorARGB Firebrick => FromArgb(0xFFB22222);
        public static ColorARGB Aqua => FromArgb(0xFF00FFFF);
        public static ColorARGB Fuchsia => FromArgb(0xFFFF00FF);
    }
}

namespace MelonLoader
{
    /// <summary>MelonLoader's log: lines go to KitLoader.log under the mod's name.</summary>
    public class MelonLogger
    {
        public static readonly ColorARGB DefaultMelonColor = ColorARGB.Cyan;
        public static readonly ColorARGB DefaultTextColor = ColorARGB.LightGray;

        public static event Action<ConsoleColor, ConsoleColor, string, string> MsgCallbackHandler;
        public static event Action<ColorARGB, ColorARGB, string, string> MsgDrawingCallbackHandler;
        public static event Action<string, string> WarningCallbackHandler;
        public static event Action<string, string> ErrorCallbackHandler;

        public MelonLogger() { }

        // The static methods log under the calling mod's name, as MelonLoader does.
        [MethodImpl(MethodImplOptions.NoInlining)] static string Caller(Assembly a) => NameOf(a);

        internal static string NameOf(Assembly a)
        {
            if (a == null || a == typeof(MelonLogger).Assembly) return "MelonLoader";
            foreach (var m in MelonBase.RegisteredMelons)
                if (m.MelonAssembly?.Assembly == a) return m.Info?.Name ?? a.GetName().Name;
            return a.GetName().Name;
        }

        internal static string Format(string txt, object[] args)
        {
            if (args == null || args.Length == 0) return txt;
            try { return string.Format(txt, args); } catch (FormatException) { return txt + " " + string.Join(" ", args); }
        }

        internal static void Write(int level, string name, string text)
        {
            text ??= "";
            var log = ForeignHost.Log(name);
            if (level == 2) { log.Error(text); try { ErrorCallbackHandler?.Invoke(name, text); } catch { } }
            else if (level == 1) { log.Warning(text); try { WarningCallbackHandler?.Invoke(name, text); } catch { } }
            else
            {
                log.Msg(text);
                try { MsgCallbackHandler?.Invoke(ConsoleColor.Cyan, ConsoleColor.Gray, name, text); } catch { }
                try { MsgDrawingCallbackHandler?.Invoke(DefaultMelonColor, DefaultTextColor, name, text); } catch { }
            }
        }

        [MethodImpl(MethodImplOptions.NoInlining)] public static void Msg(object obj) => Write(0, Caller(Assembly.GetCallingAssembly()), obj?.ToString());
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Msg(string txt) => Write(0, Caller(Assembly.GetCallingAssembly()), txt);
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Msg(string txt, params object[] args) => Write(0, Caller(Assembly.GetCallingAssembly()), Format(txt, args));
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Msg(ConsoleColor txt_color, object obj) => Write(0, Caller(Assembly.GetCallingAssembly()), obj?.ToString());
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Msg(ConsoleColor txt_color, string txt) => Write(0, Caller(Assembly.GetCallingAssembly()), txt);
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Msg(ConsoleColor txt_color, string txt, params object[] args) => Write(0, Caller(Assembly.GetCallingAssembly()), Format(txt, args));
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgDirect(ColorARGB txt_color, string txt) => Write(0, Caller(Assembly.GetCallingAssembly()), txt);
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Msg(ColorARGB txt_color, object obj) => Write(0, Caller(Assembly.GetCallingAssembly()), obj?.ToString());
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Msg(ColorARGB txt_color, string txt) => Write(0, Caller(Assembly.GetCallingAssembly()), txt);
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Msg(ColorARGB txt_color, string txt, params object[] args) => Write(0, Caller(Assembly.GetCallingAssembly()), Format(txt, args));
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgPastel(object obj) => Write(0, Caller(Assembly.GetCallingAssembly()), obj?.ToString());
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgPastel(string txt) => Write(0, Caller(Assembly.GetCallingAssembly()), txt);
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgPastel(string txt, params object[] args) => Write(0, Caller(Assembly.GetCallingAssembly()), Format(txt, args));
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgPastel(ConsoleColor txt_color, object obj) => Write(0, Caller(Assembly.GetCallingAssembly()), obj?.ToString());
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgPastel(ConsoleColor txt_color, string txt) => Write(0, Caller(Assembly.GetCallingAssembly()), txt);
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgPastel(ConsoleColor txt_color, string txt, params object[] args) => Write(0, Caller(Assembly.GetCallingAssembly()), Format(txt, args));
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgPastelDirect(ColorARGB txt_color, string txt) => Write(0, Caller(Assembly.GetCallingAssembly()), txt);
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgPastel(ColorARGB txt_color, object obj) => Write(0, Caller(Assembly.GetCallingAssembly()), obj?.ToString());
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgPastel(ColorARGB txt_color, string txt) => Write(0, Caller(Assembly.GetCallingAssembly()), txt);
        [MethodImpl(MethodImplOptions.NoInlining)] public static void MsgPastel(ColorARGB txt_color, string txt, params object[] args) => Write(0, Caller(Assembly.GetCallingAssembly()), Format(txt, args));
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Warning(object obj) => Write(1, Caller(Assembly.GetCallingAssembly()), obj?.ToString());
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Warning(string txt) => Write(1, Caller(Assembly.GetCallingAssembly()), txt);
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Warning(string txt, params object[] args) => Write(1, Caller(Assembly.GetCallingAssembly()), Format(txt, args));
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Error(object obj) => Write(2, Caller(Assembly.GetCallingAssembly()), obj?.ToString());
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Error(string txt) => Write(2, Caller(Assembly.GetCallingAssembly()), txt);
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Error(string txt, params object[] args) => Write(2, Caller(Assembly.GetCallingAssembly()), Format(txt, args));
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Error(string txt, Exception ex) => Write(2, Caller(Assembly.GetCallingAssembly()), $"{txt}\n{ex}");
        [MethodImpl(MethodImplOptions.NoInlining)] public static void WriteLine(int length = 30) => Write(0, Caller(Assembly.GetCallingAssembly()), new string('-', Math.Max(0, length)));
        [MethodImpl(MethodImplOptions.NoInlining)] public static void WriteLine(ColorARGB color, int length = 30) => Write(0, Caller(Assembly.GetCallingAssembly()), new string('-', Math.Max(0, length)));
        [MethodImpl(MethodImplOptions.NoInlining)] public static void BigError(string namesection, string txt) => Write(2, namesection, txt);

        /// <summary>A named log (each mod's <c>LoggerInstance</c> is one).</summary>
        public class Instance
        {
            internal readonly string Name;
            public Instance(string name) => Name = name;
            public Instance(string name, ColorARGB color) => Name = name;
            [Obsolete] public Instance(string name, ConsoleColor color) => Name = name;

            public void Msg(object obj) => Write(0, Name, obj?.ToString());
            public void Msg(string txt) => Write(0, Name, txt);
            public void Msg(string txt, params object[] args) => Write(0, Name, Format(txt, args));
            public void Msg(ConsoleColor txt_color, object obj) => Write(0, Name, obj?.ToString());
            public void Msg(ConsoleColor txt_color, string txt) => Write(0, Name, txt);
            public void Msg(ConsoleColor txt_color, string txt, params object[] args) => Write(0, Name, Format(txt, args));
            public void Msg(ColorARGB txt_color, object obj) => Write(0, Name, obj?.ToString());
            public void Msg(ColorARGB txt_color, string txt) => Write(0, Name, txt);
            public void Msg(ColorARGB txt_color, string txt, params object[] args) => Write(0, Name, Format(txt, args));
            public void MsgPastel(object obj) => Write(0, Name, obj?.ToString());
            public void MsgPastel(string txt) => Write(0, Name, txt);
            public void MsgPastel(string txt, params object[] args) => Write(0, Name, Format(txt, args));
            public void MsgPastel(ConsoleColor txt_color, object obj) => Write(0, Name, obj?.ToString());
            public void MsgPastel(ConsoleColor txt_color, string txt) => Write(0, Name, txt);
            public void MsgPastel(ConsoleColor txt_color, string txt, params object[] args) => Write(0, Name, Format(txt, args));
            public void MsgPastel(ColorARGB txt_color, object obj) => Write(0, Name, obj?.ToString());
            public void MsgPastel(ColorARGB txt_color, string txt) => Write(0, Name, txt);
            public void MsgPastel(ColorARGB txt_color, string txt, params object[] args) => Write(0, Name, Format(txt, args));
            public void Warning(object obj) => Write(1, Name, obj?.ToString());
            public void Warning(string txt) => Write(1, Name, txt);
            public void Warning(string txt, params object[] args) => Write(1, Name, Format(txt, args));
            public void Error(object obj) => Write(2, Name, obj?.ToString());
            public void Error(string txt) => Write(2, Name, txt);
            public void Error(string txt, params object[] args) => Write(2, Name, Format(txt, args));
            public void Error(string txt, Exception ex) => Write(2, Name, $"{txt}\n{ex}");
            public void WriteSpacer() => Write(0, Name, "");
            public void WriteLine(int length = 30) => Write(0, Name, new string('-', Math.Max(0, length)));
            public void WriteLine(ColorARGB color, int length = 30) => Write(0, Name, new string('-', Math.Max(0, length)));
            public void BigError(string txt) => Write(2, Name, txt);
        }
    }

    /// <summary>Debug lines: shown only when the game is started with --melonloader.debug (never, here).</summary>
    public static class MelonDebug
    {
        public static event Action<ConsoleColor, string> MsgCallbackHandler;
        public static event Action<string> ErrorCallbackHandler;
        public static bool IsEnabled() => false;
        public static void Msg(object obj) { }
        public static void Msg(string txt) { }
        public static void Msg(string txt, params object[] args) { }
        [MethodImpl(MethodImplOptions.NoInlining)] public static void Error(string txt) => MelonLogger.Write(2, MelonLogger.NameOf(Assembly.GetCallingAssembly()), txt);
    }
}
