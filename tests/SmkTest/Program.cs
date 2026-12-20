// The SMK stand-in without the game: see SmkTest.csproj.
if (args.Length >= 2 && args[0] == "--api") return ApiCheck.Run(args[1], args.Skip(2));
if (args.Length >= 1 && args[0] == "--selftest") return SelfTest.Run();
if (args.Length >= 4 && args[0] == "--mods") return ModsRun.Run(args[1], args.Skip(3), args[2]);
Console.WriteLine("SmkTest --selftest | --api <SMK 2.4 SuzerainModdingKit.dll> <mod dll>... | --mods <game json dir> <out dir> <mod dll>...");
return 2;
