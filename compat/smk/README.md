# Suzerain Modding Kit stand-in

`SuzerainModdingKit.dll` for mods made with the Suzerain Modding Kit (SMK) 2.4 for Suzerain 3.1 and MelonLoader, so
they run unchanged on Suzerain 4.0 through the Story Kit. It has every public type and member of SMK 2.4 with the same
signature, under SMK's assembly name and version (`SuzerainModdingKit, Version=1.0.0.0`), so a mod's DLL binds to it as
it would to the original. The original `SuzerainModdingKit.dll` is never loaded.

The game is behind `ISmkHost` (`src/Host.cs`), which the Story Kit runtime implements on Suzerain 4.0
(`runtime/Smk*.cs`): what the mods register while they initialise (decisions, bills, reports, conversation injections)
is turned into an ordinary story mod before the game reads its database, and the rest (variables, events, the decision
panel, the journal) runs on the game's 4.0 systems.

Checked without the game by `tests/SmkTest`:

    dotnet run -c Release -- --api <SMK 2.4 SuzerainModdingKit.dll> <mod DLL>...

resolves every reference the mods make to SMK against this facade and compares its public surface with SMK 2.4's. The
two Dialogue System types in SMK's signatures (`DialogueEntry`, `Conversation`) are the kit's stand-ins in
`StoryKit.Legacy` (namespace `StoryKit.Legacy.DialogueSystem`, compat/StoryKit.Legacy); nothing else differs.

## Licence

The data classes are copied from the Suzerain Modding Kit 2.4 by Shawn Bhumbla, under the ISC licence
(`LICENSE-SMK.txt`); each such file says so at the top. The rest is the Story Kit's (MIT, `../../LICENSE`).
