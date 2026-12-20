using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;

namespace SemanticVersioning;

/// <summary>A semantic version: major.minor.patch, an optional pre-release and build.</summary>
public class Version : IComparable<Version>, IComparable, IEquatable<Version>
{
    static readonly Regex Strict = new(@"^\s*v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z\-\.]+))?(?:\+([0-9A-Za-z\-\.]+))?\s*$", RegexOptions.Compiled);
    static readonly Regex Loose = new(@"^\s*[v=\s]*(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.\d+)?-?([0-9A-Za-z\-\.]+?)?(?:\+([0-9A-Za-z\-\.]+))?\s*$", RegexOptions.Compiled);

    public int Major { get; }
    public int Minor { get; }
    public int Patch { get; }
    public string PreRelease { get; }
    public string Build { get; }
    public bool IsPreRelease => !string.IsNullOrEmpty(PreRelease);

    public Version(string input, bool loose = false)
    {
        var m = (loose ? Loose : Strict).Match(input ?? "");
        if (!m.Success) throw new ArgumentException($"Invalid version string: {input}");
        Major = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture);
        Minor = m.Groups[2].Success ? int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture) : 0;
        Patch = m.Groups[3].Success ? int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture) : 0;
        PreRelease = m.Groups[4].Success && m.Groups[4].Value.Length > 0 ? m.Groups[4].Value : null;
        Build = m.Groups[5].Success && m.Groups[5].Value.Length > 0 ? m.Groups[5].Value : null;
    }

    public Version(int major, int minor, int patch, string preRelease = null, string build = null)
    {
        Major = major;
        Minor = minor;
        Patch = patch;
        PreRelease = string.IsNullOrEmpty(preRelease) ? null : preRelease;
        Build = string.IsNullOrEmpty(build) ? null : build;
    }

    public Version BaseVersion() => new(Major, Minor, Patch);

    public override string ToString() => $"{Major}.{Minor}.{Patch}" + (IsPreRelease ? "-" + PreRelease : "") + (Build != null ? "+" + Build : "");
    public string Clean() => $"{Major}.{Minor}.{Patch}" + (IsPreRelease ? "-" + PreRelease : "");

    public override int GetHashCode() => HashCode.Combine(Major, Minor, Patch, PreRelease);
    public bool Equals(Version other) => other is not null && CompareTo(other) == 0;
    public override bool Equals(object other) => Equals(other as Version);
    public int CompareTo(object obj) => obj switch { null => 1, Version v => CompareTo(v), _ => throw new ArgumentException("Object is not a Version") };

    public int CompareTo(Version other)
    {
        if (other is null) return 1;
        int r = Major.CompareTo(other.Major);
        if (r != 0) return r;
        r = Minor.CompareTo(other.Minor);
        if (r != 0) return r;
        r = Patch.CompareTo(other.Patch);
        if (r != 0) return r;
        if (!IsPreRelease) return other.IsPreRelease ? 1 : 0;
        if (!other.IsPreRelease) return -1;
        var a = PreRelease.Split('.');
        var b = other.PreRelease.Split('.');
        for (int i = 0; i < Math.Min(a.Length, b.Length); i++)
        {
            bool an = int.TryParse(a[i], out var ai), bn = int.TryParse(b[i], out var bi);
            r = an && bn ? ai.CompareTo(bi) : an ? -1 : bn ? 1 : string.CompareOrdinal(a[i], b[i]);
            if (r != 0) return r;
        }
        return a.Length.CompareTo(b.Length);
    }

    public static Version Parse(string input, bool loose = false) => new(input, loose);
    public static bool TryParse(string input, out Version result) => TryParse(input, false, out result);

    public static bool TryParse(string input, bool loose, out Version result)
    {
        try { result = new Version(input, loose); return true; }
        catch { result = null; return false; }
    }

    public static bool operator ==(Version a, Version b) => a is null ? b is null : a.Equals(b);
    public static bool operator !=(Version a, Version b) => !(a == b);
    public static bool operator >(Version a, Version b) => a is not null && a.CompareTo(b) > 0;
    public static bool operator >=(Version a, Version b) => a is null ? b is null : a.CompareTo(b) >= 0;
    public static bool operator <(Version a, Version b) => b is not null && b.CompareTo(a) > 0;
    public static bool operator <=(Version a, Version b) => b is null ? a is null : b.CompareTo(a) >= 0;
}

/// <summary>An npm-style version range: comparators (&gt;=1.2.0 &lt;2.0.0), x-ranges (1.x, *), tilde (~1.2), caret
/// (^1.2.3), hyphen ranges (1.2 - 2.3) and alternatives joined by ||.</summary>
public class Range : IEquatable<Range>
{
    readonly string _spec;
    readonly List<List<(string op, Version v)>> _sets = new();

    public Range(string rangeSpec, bool loose = false)
    {
        _spec = rangeSpec ?? "";
        foreach (var alt in _spec.Split(new[] { "||" }, StringSplitOptions.None))
            _sets.Add(ParseSet(alt.Trim(), loose));
    }

    static List<(string, Version)> ParseSet(string s, bool loose)
    {
        var r = new List<(string, Version)>();
        if (s.Length == 0 || s == "*" || s.Equals("x", StringComparison.OrdinalIgnoreCase)) return r;
        var hy = Regex.Match(s, @"^(\S+)\s+-\s+(\S+)$");
        if (hy.Success)
        {
            var (lo, _) = Partial(hy.Groups[1].Value);
            r.Add((">=", lo.v));
            var (hi, hiParts) = Partial(hy.Groups[2].Value);
            if (hiParts == 3) r.Add(("<=", hi.v));
            else if (hiParts == 2) r.Add(("<", new Version(hi.v.Major, hi.v.Minor + 1, 0)));
            else r.Add(("<", new Version(hi.v.Major + 1, 0, 0)));
            return r;
        }
        // Join "op version" written with a space ("> 1.2") into one token.
        var tokens = Regex.Replace(s, @"(<=|>=|<|>|=|~>|~|\^)\s+", "$1").Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var tok in tokens)
        {
            var m = Regex.Match(tok, @"^(<=|>=|<|>|=|~>|~|\^)?(.*)$");
            var op = m.Groups[1].Value;
            var (p, parts) = Partial(m.Groups[2].Value);
            var v = p.v;
            if (parts == 0) { if (op is "<" or ">") r.Add((op == "<" ? "<" : ">", new Version(0, 0, 0))); continue; }
            switch (op)
            {
                case "~" or "~>":
                    r.Add((">=", v));
                    r.Add(("<", parts == 1 ? new Version(v.Major + 1, 0, 0) : new Version(v.Major, v.Minor + 1, 0)));
                    break;
                case "^":
                    r.Add((">=", v));
                    if (v.Major > 0 || parts == 1) r.Add(("<", new Version(v.Major + 1, 0, 0)));
                    else if (v.Minor > 0 || parts == 2) r.Add(("<", new Version(0, v.Minor + 1, 0)));
                    else r.Add(("<", new Version(0, 0, v.Patch + 1)));
                    break;
                case "" or "=":
                    if (parts == 3) r.Add(("=", v));
                    else
                    {
                        r.Add((">=", v));
                        r.Add(("<", parts == 1 ? new Version(v.Major + 1, 0, 0) : new Version(v.Major, v.Minor + 1, 0)));
                    }
                    break;
                case ">":
                    if (parts == 3) r.Add((">", v));
                    else r.Add((">=", parts == 1 ? new Version(v.Major + 1, 0, 0) : new Version(v.Major, v.Minor + 1, 0)));
                    break;
                case "<=":
                    if (parts == 3) r.Add(("<=", v));
                    else r.Add(("<", parts == 1 ? new Version(v.Major + 1, 0, 0) : new Version(v.Major, v.Minor + 1, 0)));
                    break;
                default:
                    r.Add((op, v));
                    break;
            }
        }
        return r;
    }

    /// <summary>A version with x/* parts; the count of parts given (0 for "*").</summary>
    static ((string, Version v), int) Partial(string s)
    {
        s = s.Trim().TrimStart('v', '=');
        string pre = null, build = null;
        int plus = s.IndexOf('+');
        if (plus >= 0) { build = s[(plus + 1)..]; s = s[..plus]; }
        int dash = s.IndexOf('-');
        if (dash >= 0) { pre = s[(dash + 1)..]; s = s[..dash]; }
        var bits = s.Split('.');
        var nums = new int[3];
        int given = 0;
        for (int i = 0; i < Math.Min(3, bits.Length); i++)
        {
            if (bits[i] is "x" or "X" or "*" or "") break;
            if (!int.TryParse(bits[i], NumberStyles.None, CultureInfo.InvariantCulture, out nums[i])) throw new ArgumentException($"Invalid range: {s}");
            given++;
        }
        return (("", new Version(nums[0], nums[1], nums[2], given == 3 ? pre : null, build)), given);
    }

    public bool IsSatisfied(Version version, bool includePrerelease = false)
    {
        if (version is null) return false;
        foreach (var set in _sets)
        {
            if (!set.All(c => Test(c.op, c.v, version))) continue;
            if (version.IsPreRelease && !includePrerelease)
            {
                // A pre-release only matches a comparator that names a pre-release of the same major.minor.patch.
                if (!set.Any(c => c.v.IsPreRelease && c.v.Major == version.Major && c.v.Minor == version.Minor && c.v.Patch == version.Patch)) continue;
            }
            return true;
        }
        return false;
    }

    static bool Test(string op, Version want, Version v) => op switch
    {
        ">=" => v >= want,
        "<=" => v <= want,
        ">" => v > want,
        "<" => v < want,
        _ => v == want,
    };

    public bool IsSatisfied(string versionString, bool loose = false, bool includePrerelease = false) =>
        Version.TryParse(versionString, loose, out var v) && IsSatisfied(v, includePrerelease);

    public IEnumerable<Version> Satisfying(IEnumerable<Version> versions, bool includePrerelease = false) => versions.Where(v => IsSatisfied(v, includePrerelease));
    public IEnumerable<string> Satisfying(IEnumerable<string> versions, bool loose = false, bool includePrerelease = false) => versions.Where(v => IsSatisfied(v, loose, includePrerelease));
    public Version MaxSatisfying(IEnumerable<Version> versions, bool includePrerelease = false) => Satisfying(versions, includePrerelease).Max();
    public string MaxSatisfying(IEnumerable<string> versionStrings, bool loose = false, bool includePrerelease = false) =>
        Satisfying(versionStrings, loose, includePrerelease).OrderBy(s => new Version(s, loose)).LastOrDefault();

    public Range Intersect(Range other)
    {
        if (other is null) return this;
        var parts = new List<string>();
        foreach (var a in _spec.Split(new[] { "||" }, StringSplitOptions.None))
        foreach (var b in other._spec.Split(new[] { "||" }, StringSplitOptions.None))
            parts.Add($"{a.Trim()} {b.Trim()}".Trim());
        return new Range(string.Join(" || ", parts));
    }

    public override string ToString() => _spec;
    public bool Equals(Range other) => other is not null && _spec == other._spec;
    public override bool Equals(object other) => Equals(other as Range);
    public static bool operator ==(Range a, Range b) => a is null ? b is null : a.Equals(b);
    public static bool operator !=(Range a, Range b) => !(a == b);
    public override int GetHashCode() => _spec.GetHashCode();

    public static bool IsSatisfied(string rangeSpec, string versionString, bool loose = false, bool includePrerelease = false) =>
        new Range(rangeSpec, loose).IsSatisfied(versionString, loose, includePrerelease);
    public static IEnumerable<string> Satisfying(string rangeSpec, IEnumerable<string> versions, bool loose = false, bool includePrerelease = false) =>
        new Range(rangeSpec, loose).Satisfying(versions, loose, includePrerelease);
    public static string MaxSatisfying(string rangeSpec, IEnumerable<string> versionStrings, bool loose = false, bool includePrerelease = false) =>
        new Range(rangeSpec, loose).MaxSatisfying(versionStrings, loose, includePrerelease);
    public static Range Parse(string rangeSpec, bool loose = false) => new(rangeSpec, loose);
    public static bool TryParse(string rangeSpec, out Range result) => TryParse(rangeSpec, false, out result);

    public static bool TryParse(string rangeSpec, bool loose, out Range result)
    {
        try { result = new Range(rangeSpec, loose); return true; }
        catch { result = null; return false; }
    }
}
