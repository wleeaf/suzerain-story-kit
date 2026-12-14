SUZERAIN STORY KIT 0.1.0 (UNOFFICIAL)
A free, fan-made kit that lets Suzerain 4.0 load story mods.

This is a fan project. It is not made, endorsed or supported by Torpor Games.
Suzerain belongs to Torpor Games. This package contains none of the game's
files, and it never touches the store, DLC ownership, purchases or ads. It is
free: if anyone asks you to pay for it, it did not come from us.

WHAT IS IN THIS ZIP
- version.dll and the KitLoader folder: KitLoader 0.1.0, a small open-source
  mod loader for Suzerain (MIT licence). It takes the place of MelonLoader.
  It brings its own .NET runtime (KitLoader\dotnet), so nothing is installed
  on your system and nothing is downloaded.
- KitLoader\Mods\ModKit.Runtime.dll: ModKit Runtime 0.1.0, which loads the
  story mods into the game's own story database.
- An empty StoryMods folder. Each story mod goes into it, in a folder of its
  own (for example StoryMods\zille-war).
- This file.

REQUIREMENTS
- Suzerain on Steam, game version 4.0 (tested with 4.0.0.1.218).
- Windows 10 or 11 (x64), or Linux / Steam Deck through Proton.
- A story mod may need a DLC; The Zille War needs Kingdom of Rizia.

INSTALL (WINDOWS)
1. Close the game. If MelonLoader is installed (for example from The Zille
   War 1.5.0 for Suzerain 3.1), remove it first: see "COMING FROM MELONLOADER"
   below. Only one loader can be installed, because both load as version.dll.
2. In Steam, right-click Suzerain > Manage > Browse local files.
3. Extract everything in this zip into that folder. Afterwards version.dll
   sits next to Suzerain.exe, with the KitLoader and StoryMods folders beside it.
4. Extract each story mod's zip into the same folder (it fills StoryMods).
5. Start the game. The first start takes about one to two minutes longer:
   KitLoader prepares itself from your own copy of the game. This happens
   once, and once more after a game update.

INSTALL (LINUX / STEAM DECK, PROTON)
Do steps 1 to 5 above. Before starting the game, in Steam right-click
Suzerain > Properties > General > Launch Options and paste:
    WINEDLLOVERRIDES="version=n,b" %command%
Without it, Proton ignores version.dll and the game starts without mods.
If you used MelonLoader before, this launch option is already there; keep it.
On Steam Deck, do the install in Desktop Mode, then play in Game Mode.

CHECKING THAT IT WORKS
Open KitLoader.log in the game folder after reaching the main menu. It should
contain "Mods are running." and, from ModKit Runtime, "story mod(s) in" with
the names of your story mods, then "Load report written".
StoryMods\load-report.json says, for each story mod, what was loaded and what
was skipped and why.
The runtime also writes a few files of its own into StoryMods
(game-index.json, dialogue-index-*.json, war-index.json, load-report.json):
they describe your copy of the game for the mods and the editor, and are
rebuilt when needed.

If something goes wrong, KitLoader writes the reason to KitLoader.log and the
game starts without mods. KitLoader.prev.log is the run before.
- No KitLoader.log at all: version.dll is not next to Suzerain.exe, an
  antivirus removed it, or (Linux / Steam Deck) the launch option is missing.
- Please report problems with KitLoader.log and StoryMods\load-report.json.

COMING FROM MELONLOADER (AND THE ZILLE WAR 1.5.0 FOR SUZERAIN 3.1)
The old Zille War ran on MelonLoader with the Suzerain Modding Kit 2.4. Neither
works on Suzerain 4.0. The new Zille War is a story mod for this kit.
1. Close the game.
2. If the game folder has "Uninstall The Zille War.bat" (Windows) or
   "uninstall-the-zille-war.sh" (Linux / Steam Deck), run it. It removes the
   old mod, the Suzerain Modding Kit and MelonLoader, and leaves your saves
   alone. When it says you can delete the "moddingkit" save folder: don't.
   Or delete these by hand, those that exist, from the game folder:
     version.dll
     dobby.dll
     the MelonLoader folder
     the UserLibs folder
     Mods\ZilleWar.dll and Mods\SuzerainModdingKit.dll
     UserData\ZilleWar, UserData\Loader.cfg, UserData\MelonPreferences.cfg,
       UserData\MelonStartScreen.cfg
     LICENSES\MelonLoader-LICENSE.md, LICENSES\SuzerainModdingKit-LICENSE.txt
     "README - The Zille War.txt"
   Other MelonLoader mods in Mods or Plugins don't run under KitLoader; those
   folders can stay, they do nothing without MelonLoader.
3. Install this kit and the new Zille War as described above. On Linux and
   Steam Deck the launch option stays as it was.

YOUR SAVES
Saves are never touched by installing or uninstalling. Back them up before
modding, as with any mod. They are in:
  Windows: %USERPROFILE%\AppData\LocalLow\Torpor Games\Suzerain
  Proton:  <Steam library>/steamapps/compatdata/1207650/pfx/drive_c/users/
           steamuser/AppData/LocalLow/Torpor Games/Suzerain
Saves made with the old Zille War carry over: when you load one, the new Zille
War reads the old mod's values (the war, its phases, the cities held, what the
papers already printed) from the "moddingkit" folder inside that save folder,
and the game continues from there. Keep that folder.

SWITCH MODS OFF WITHOUT UNINSTALLING
- One story mod: move its folder out of StoryMods.
- Everything: create an empty file named "disabled" in the KitLoader folder,
  or add --kitloader-off to the launch options. Delete it / remove it again
  to switch back on.

UNINSTALL
Close the game, then delete from the game folder:
  version.dll
  the KitLoader folder
  the StoryMods folder (your story mods are in it)
  KitLoader.log and KitLoader.prev.log
  "README - Suzerain Story Kit.txt" and the story mods' README files
On Linux / Steam Deck, clear the launch option if no other mod needs it.
Saves are kept. A game played with a story mod should be continued with it.

LICENCES AND SOURCES
KitLoader: MIT licence. Its licence and those of the libraries it uses
(Il2CppInterop, HarmonyX, MonoMod, Cpp2IL, MinHook and others) are in
KitLoader\licenses; the .NET runtime's licence and notices are in
KitLoader\dotnet. KitLoader and ModKit Runtime build reproducibly: the same
source gives the same files, byte for byte.
