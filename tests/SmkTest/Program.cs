// The SMK stand-in without the game: see SmkTest.csproj.
if (args.Length >= 2 && args[0] == "--api") return ApiCheck.Run(args[1], args.Skip(2));
if (args.Length >= 1 && args[0] == "--selftest") return SelfTest.Run();
Console.WriteLine("SmkTest --selftest | --api <SMK 2.4 SuzerainModdingKit.dll> <mod dll>...");
return 2;
