// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).

namespace SuzerainModdingKit.Journal;

/// <summary>
/// Experimental: Use at your own risk. Only supports Sordland.
/// </summary>
public class CustomJournalEntryData
{
    public string Name
    {
        get;
    }
    public string Description
    {
        get;
    }
    public int TurnNum
    {
        get;
    }

    public CustomJournalEntryData(string name, string description, int turnNum)
    {
        Name = name ?? throw new ArgumentNullException(nameof(name));
        Description = description ?? throw new ArgumentNullException(nameof(description));
        TurnNum = turnNum;
    }
}
