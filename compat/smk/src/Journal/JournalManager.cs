// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: the journal behind ISmkHost.

namespace SuzerainModdingKit.Journal;

public static class JournalManager
{
    public static void AddCustomJournalEntry(CustomJournalEntryData entry)
    {
        GameState.ThrowIfInactive();

        ArgumentNullException.ThrowIfNull(entry);
        SmkHost.Current.AddJournalEntry(entry);
    }
}
