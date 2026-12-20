using System;
using System.Globalization;
using System.Runtime.Serialization;

namespace Semver;

/// <summary>A semantic version (major.minor.patch-prerelease+build), as MelonLoader's attributes carry it.</summary>
[Serializable]
public sealed class SemVersion : IComparable<SemVersion>, IComparable, ISerializable
{
    public int Major { get; }
    public int Minor { get; }
    public int Patch { get; }
    public string Prerelease { get; }
    public string Build { get; }

    public SemVersion(int major, int minor = 0, int patch = 0, string prerelease = "", string build = "")
    {
        Major = major;
        Minor = minor;
        Patch = patch;
        Prerelease = prerelease ?? "";
        Build = build ?? "";
    }

    public SemVersion(Version version) : this(version?.Major ?? 0, version?.Minor ?? 0, Math.Max(0, version?.Build ?? 0)) { }

    SemVersion(SerializationInfo info, StreamingContext context)
    {
        var v = Parse(info.GetString("SemVersion"));
        Major = v.Major; Minor = v.Minor; Patch = v.Patch; Prerelease = v.Prerelease; Build = v.Build;
    }

    public void GetObjectData(SerializationInfo info, StreamingContext context) => info.AddValue("SemVersion", ToString());

    public static SemVersion Parse(string version, bool strict = false)
    {
        if (!TryParse(version, out var v, strict)) throw new ArgumentException($"Invalid version '{version}'.", nameof(version));
        return v;
    }

    public static bool TryParse(string version, out SemVersion semver, bool strict = false)
    {
        semver = null;
        if (string.IsNullOrWhiteSpace(version)) return false;
        var s = version.Trim();
        if (s.StartsWith("v", StringComparison.OrdinalIgnoreCase)) s = s[1..];
        string build = "", pre = "";
        int plus = s.IndexOf('+');
        if (plus >= 0) { build = s[(plus + 1)..]; s = s[..plus]; }
        int dash = s.IndexOf('-');
        if (dash >= 0) { pre = s[(dash + 1)..]; s = s[..dash]; }
        var parts = s.Split('.');
        if (parts.Length == 0 || parts.Length > 4 || (strict && parts.Length != 3)) return false;
        var nums = new int[3];
        for (int i = 0; i < Math.Min(3, parts.Length); i++)
            if (!int.TryParse(parts[i], NumberStyles.None, CultureInfo.InvariantCulture, out nums[i])) return false;
        semver = new SemVersion(nums[0], nums[1], nums[2], pre, build);
        return true;
    }

    public static bool Equals(SemVersion versionA, SemVersion versionB) => ReferenceEquals(versionA, versionB) || (versionA is not null && versionA.Equals(versionB));
    public static int Compare(SemVersion versionA, SemVersion versionB) => ReferenceEquals(versionA, null) ? (ReferenceEquals(versionB, null) ? 0 : -1) : versionA.CompareTo(versionB);

    public SemVersion Change(int? major = null, int? minor = null, int? patch = null, string prerelease = null, string build = null) =>
        new(major ?? Major, minor ?? Minor, patch ?? Patch, prerelease ?? Prerelease, build ?? Build);

    public override string ToString() => $"{Major}.{Minor}.{Patch}" + (Prerelease.Length > 0 ? "-" + Prerelease : "") + (Build.Length > 0 ? "+" + Build : "");

    public int CompareTo(object obj) => CompareTo(obj as SemVersion);

    public int CompareTo(SemVersion other)
    {
        var r = CompareByPrecedence(other);
        return r != 0 ? r : string.CompareOrdinal(Build, other?.Build ?? "");
    }

    public bool PrecedenceMatches(SemVersion other) => CompareByPrecedence(other) == 0;

    public int CompareByPrecedence(SemVersion other)
    {
        if (other is null) return 1;
        int r = Major.CompareTo(other.Major);
        if (r != 0) return r;
        r = Minor.CompareTo(other.Minor);
        if (r != 0) return r;
        r = Patch.CompareTo(other.Patch);
        if (r != 0) return r;
        if (Prerelease.Length == 0) return other.Prerelease.Length == 0 ? 0 : 1;
        if (other.Prerelease.Length == 0) return -1;
        var a = Prerelease.Split('.');
        var b = other.Prerelease.Split('.');
        for (int i = 0; i < Math.Min(a.Length, b.Length); i++)
        {
            bool an = int.TryParse(a[i], out var ai), bn = int.TryParse(b[i], out var bi);
            r = an && bn ? ai.CompareTo(bi) : an ? -1 : bn ? 1 : string.CompareOrdinal(a[i], b[i]);
            if (r != 0) return r;
        }
        return a.Length.CompareTo(b.Length);
    }

    public override bool Equals(object obj) => obj is SemVersion o && Major == o.Major && Minor == o.Minor && Patch == o.Patch && Prerelease == o.Prerelease && Build == o.Build;
    public override int GetHashCode() => HashCode.Combine(Major, Minor, Patch, Prerelease, Build);

    public static implicit operator SemVersion(string version) => Parse(version);
    public static bool operator ==(SemVersion left, SemVersion right) => Equals(left, right);
    public static bool operator !=(SemVersion left, SemVersion right) => !Equals(left, right);
    public static bool operator >(SemVersion left, SemVersion right) => Compare(left, right) > 0;
    public static bool operator >=(SemVersion left, SemVersion right) => Compare(left, right) >= 0;
    public static bool operator <(SemVersion left, SemVersion right) => Compare(left, right) < 0;
    public static bool operator <=(SemVersion left, SemVersion right) => Compare(left, right) <= 0;
}
