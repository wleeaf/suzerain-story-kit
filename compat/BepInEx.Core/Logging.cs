using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using BepInEx.Core.Logging.Interpolation;
using StoryKit.Foreign;

namespace BepInEx.Logging
{
    [Flags]
    public enum LogLevel
    {
        None = 0,
        Fatal = 1,
        Error = 2,
        Warning = 4,
        Message = 8,
        Info = 16,
        Debug = 32,
        All = Fatal | Error | Warning | Message | Info | Debug,
    }

    public static class LogLevelExtensions
    {
        public static LogLevel GetHighestLevel(this LogLevel levels)
        {
            foreach (LogLevel l in new[] { LogLevel.Fatal, LogLevel.Error, LogLevel.Warning, LogLevel.Message, LogLevel.Info, LogLevel.Debug })
                if ((levels & l) != 0) return l;
            return LogLevel.None;
        }

        public static ConsoleColor GetConsoleColor(this LogLevel level) => level.GetHighestLevel() switch
        {
            LogLevel.Fatal => ConsoleColor.Red,
            LogLevel.Error => ConsoleColor.DarkRed,
            LogLevel.Warning => ConsoleColor.Yellow,
            LogLevel.Message => ConsoleColor.White,
            LogLevel.Debug => ConsoleColor.DarkGray,
            _ => ConsoleColor.Gray,
        };
    }

    public interface ILogSource : IDisposable
    {
        string SourceName { get; }
        event EventHandler<LogEventArgs> LogEvent;
    }

    public interface ILogListener : IDisposable
    {
        LogLevel LogLevelFilter { get; }
        void LogEvent(object sender, LogEventArgs eventArgs);
    }

    public class LogEventArgs : EventArgs
    {
        public LogEventArgs(object data, LogLevel level, ILogSource source)
        {
            Data = data;
            Level = level;
            Source = source;
        }

        public object Data { get; protected set; }
        public LogLevel Level { get; protected set; }
        public ILogSource Source { get; protected set; }
        public override string ToString() => $"[{Level,-7}:{Source?.SourceName,10}] {Data}";
        public string ToStringLine() => ToString() + Environment.NewLine;
    }

    /// <summary>BepInEx's log hub. Every source's lines go to KitLoader.log under the source's name (Debug lines only
    /// when STORYKIT_LOG_DEBUG=1); listeners a plugin adds get them too.</summary>
    public static class Logger
    {
        static readonly List<ILogSource> SourceList = new();
        static readonly List<ILogListener> ListenerList = new();
        static readonly KitListener Kit = new();

        static Logger()
        {
            ListenedLogLevels = Environment.GetEnvironmentVariable("STORYKIT_LOG_DEBUG") == "1" ? LogLevel.All : LogLevel.All & ~LogLevel.Debug;
        }

        public static LogLevel ListenedLogLevels { get; private set; }
        public static ICollection<ILogListener> Listeners { get { lock (ListenerList) return new Collection<ILogListener>(ListenerList); } }
        public static ICollection<ILogSource> Sources { get { lock (SourceList) return new Collection<ILogSource>(SourceList, OnSourceAdded, OnSourceRemoved); } }

        public static ManualLogSource CreateLogSource(string sourceName)
        {
            var s = new ManualLogSource(sourceName);
            lock (SourceList) SourceList.Add(s);
            s.LogEvent += Dispatch;
            return s;
        }

        static void OnSourceAdded(ILogSource s) => s.LogEvent += Dispatch;
        static void OnSourceRemoved(ILogSource s) => s.LogEvent -= Dispatch;

        internal static void Dispatch(object sender, LogEventArgs e)
        {
            Kit.LogEvent(sender, e);
            ILogListener[] listeners;
            lock (ListenerList) listeners = ListenerList.ToArray();
            foreach (var l in listeners)
            {
                if ((l.LogLevelFilter & e.Level) == 0) continue;
                try { l.LogEvent(sender, e); } catch { }
            }
        }

        /// <summary>A live view of a list (adding to Logger.Listeners or Logger.Sources adds to the hub).</summary>
        sealed class Collection<T> : ICollection<T>
        {
            readonly List<T> _list;
            readonly Action<T> _added, _removed;
            public Collection(List<T> list, Action<T> added = null, Action<T> removed = null) { _list = list; _added = added; _removed = removed; }
            public int Count { get { lock (_list) return _list.Count; } }
            public bool IsReadOnly => false;
            public void Add(T item) { lock (_list) _list.Add(item); _added?.Invoke(item); }
            public void Clear() { T[] all; lock (_list) { all = _list.ToArray(); _list.Clear(); } foreach (var x in all) _removed?.Invoke(x); }
            public bool Contains(T item) { lock (_list) return _list.Contains(item); }
            public void CopyTo(T[] array, int arrayIndex) { lock (_list) _list.CopyTo(array, arrayIndex); }
            public bool Remove(T item) { bool r; lock (_list) r = _list.Remove(item); if (r) _removed?.Invoke(item); return r; }
            public IEnumerator<T> GetEnumerator() { T[] all; lock (_list) all = _list.ToArray(); return ((IEnumerable<T>)all).GetEnumerator(); }
            System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator() => GetEnumerator();
        }

        sealed class KitListener
        {
            public void LogEvent(object sender, LogEventArgs e)
            {
                if ((ListenedLogLevels & e.Level) == 0) return;
                var log = ForeignHost.Log(e.Source?.SourceName ?? "BepInEx");
                var text = e.Data?.ToString() ?? "null";
                var level = e.Level.GetHighestLevel();
                switch (level)
                {
                    case LogLevel.Fatal: log.Error("[Fatal] " + text); break;
                    case LogLevel.Error: log.Error(text); break;
                    case LogLevel.Warning: log.Warning(text); break;
                    case LogLevel.Debug: log.Msg("[Debug] " + text); break;
                    default: log.Msg(text); break;
                }
            }
        }
    }

    public class ManualLogSource : ILogSource
    {
        public ManualLogSource(string sourceName) => SourceName = sourceName;
        public string SourceName { get; }
        public event EventHandler<LogEventArgs> LogEvent;

        public void Dispose() { }

        public void Log(LogLevel level, object data) => LogEvent?.Invoke(this, new LogEventArgs(data, level, this));

        public void Log(LogLevel level, BepInExLogInterpolatedStringHandler logHandler)
        {
            if (logHandler != null && logHandler.Enabled) Log(level, logHandler.ToString());
        }

        public void LogFatal(object data) => Log(LogLevel.Fatal, data);
        public void LogFatal(BepInExFatalLogInterpolatedStringHandler logHandler) => Log(LogLevel.Fatal, logHandler);
        public void LogError(object data) => Log(LogLevel.Error, data);
        public void LogError(BepInExErrorLogInterpolatedStringHandler logHandler) => Log(LogLevel.Error, logHandler);
        public void LogWarning(object data) => Log(LogLevel.Warning, data);
        public void LogWarning(BepInExWarningLogInterpolatedStringHandler logHandler) => Log(LogLevel.Warning, logHandler);
        public void LogMessage(object data) => Log(LogLevel.Message, data);
        public void LogMessage(BepInExMessageLogInterpolatedStringHandler logHandler) => Log(LogLevel.Message, logHandler);
        public void LogInfo(object data) => Log(LogLevel.Info, data);
        public void LogInfo(BepInExInfoLogInterpolatedStringHandler logHandler) => Log(LogLevel.Info, logHandler);
        public void LogDebug(object data) => Log(LogLevel.Debug, data);
        public void LogDebug(BepInExDebugLogInterpolatedStringHandler logHandler) => Log(LogLevel.Debug, logHandler);
    }

    /// <summary>Lines Harmony logs, as a source.</summary>
    public class HarmonyLogSource : ILogSource
    {
        public HarmonyLogSource() { }
        public string SourceName => "HarmonyX";
        public event EventHandler<LogEventArgs> LogEvent;
        public void Dispose() { }
        internal void Raise(LogLevel level, object data) => LogEvent?.Invoke(this, new LogEventArgs(data, level, this));
    }
}

namespace BepInEx.Core.Logging.Interpolation
{
    using BepInEx.Logging;

    /// <summary>Builds a log line from an interpolated string, only when that level is logged.</summary>
    [System.Runtime.CompilerServices.InterpolatedStringHandler]
    public class BepInExLogInterpolatedStringHandler
    {
        readonly StringBuilder _sb;

        public BepInExLogInterpolatedStringHandler(int literalLength, int formattedCount, LogLevel logLevel, out bool isEnabled)
        {
            Enabled = (logLevel & Logger.ListenedLogLevels) != LogLevel.None;
            isEnabled = Enabled;
            _sb = Enabled ? new StringBuilder(literalLength + formattedCount * 8) : null;
        }

        public bool Enabled { get; }

        public void AppendLiteral(string s)
        {
            if (Enabled) _sb.Append(s);
        }

        public void AppendFormatted<T>(T t)
        {
            if (Enabled) _sb.Append(t?.ToString());
        }

        public void AppendFormatted<T>(T t, string format) where T : IFormattable
        {
            if (Enabled) _sb.Append(t?.ToString(format, null));
        }

        public void AppendFormatted(IntPtr t, string format)
        {
            if (Enabled) _sb.Append(t.ToString(format));
        }

        public override string ToString() => _sb?.ToString() ?? "";
    }

    [System.Runtime.CompilerServices.InterpolatedStringHandler]
    public class BepInExFatalLogInterpolatedStringHandler : BepInExLogInterpolatedStringHandler
    {
        public BepInExFatalLogInterpolatedStringHandler(int literalLength, int formattedCount, out bool isEnabled) : base(literalLength, formattedCount, LogLevel.Fatal, out isEnabled) { }
    }

    [System.Runtime.CompilerServices.InterpolatedStringHandler]
    public class BepInExErrorLogInterpolatedStringHandler : BepInExLogInterpolatedStringHandler
    {
        public BepInExErrorLogInterpolatedStringHandler(int literalLength, int formattedCount, out bool isEnabled) : base(literalLength, formattedCount, LogLevel.Error, out isEnabled) { }
    }

    [System.Runtime.CompilerServices.InterpolatedStringHandler]
    public class BepInExWarningLogInterpolatedStringHandler : BepInExLogInterpolatedStringHandler
    {
        public BepInExWarningLogInterpolatedStringHandler(int literalLength, int formattedCount, out bool isEnabled) : base(literalLength, formattedCount, LogLevel.Warning, out isEnabled) { }
    }

    [System.Runtime.CompilerServices.InterpolatedStringHandler]
    public class BepInExMessageLogInterpolatedStringHandler : BepInExLogInterpolatedStringHandler
    {
        public BepInExMessageLogInterpolatedStringHandler(int literalLength, int formattedCount, out bool isEnabled) : base(literalLength, formattedCount, LogLevel.Message, out isEnabled) { }
    }

    [System.Runtime.CompilerServices.InterpolatedStringHandler]
    public class BepInExInfoLogInterpolatedStringHandler : BepInExLogInterpolatedStringHandler
    {
        public BepInExInfoLogInterpolatedStringHandler(int literalLength, int formattedCount, out bool isEnabled) : base(literalLength, formattedCount, LogLevel.Info, out isEnabled) { }
    }

    [System.Runtime.CompilerServices.InterpolatedStringHandler]
    public class BepInExDebugLogInterpolatedStringHandler : BepInExLogInterpolatedStringHandler
    {
        public BepInExDebugLogInterpolatedStringHandler(int literalLength, int formattedCount, out bool isEnabled) : base(literalLength, formattedCount, LogLevel.Debug, out isEnabled) { }
    }
}
