SUZERAIN STORY KIT @KIT_VER@ (UNOFFICIAL)
A free, fan-made kit that lets Suzerain 4.0 load story mods.

This is a fan project. It is not made, endorsed or supported by Torpor Games.
Suzerain belongs to Torpor Games. This package contains none of the game's
files, and it never touches the store, DLC ownership, purchases or ads. It is
free: if anyone asks you to pay for it, it did not come from us.

PLAYING STORY MODS
The install steps are below, under INSTALL. The same steps, and every new
version of the kit, are on its Nexus Mods page:
    https://www.nexusmods.com/suzerain/mods/22

MAKING YOUR OWN STORY MODS
Use the editor at https://storykit.wleeaf.dev. Install the kit first (it
is how you test your mod in the game); the site's Set up page then connects
the editor to your game.

WHAT IS IN THIS ZIP
- version.dll and the KitLoader folder: KitLoader 0.1.0, the kit's own small
  open-source mod loader for Suzerain (MIT licence). It brings its own .NET
  runtime (KitLoader\dotnet), so nothing is installed
  on your system and nothing is downloaded.
- KitLoader\Mods\ModKit.Runtime.dll: ModKit Runtime @KIT_VER@, which loads the
  story mods into the game's own story database.
- KitLoader\Mods\libs\compat: the kit's own stand-ins for MelonLoader and
  BepInEx 6, so mods made for those loaders run from StoryMods (see
  MELONLOADER AND BEPINEX MODS), and for the 3.1 dialogue types such mods
  name. They are loaded only when such a mod is there.
- An empty StoryMods folder. Each story mod goes into it, in a folder of its
  own (for example StoryMods\zille-war).
- This file.

WHAT'S NEW SINCE 0.3.0
- 0.7.0: mods can move the lines and answers of the game's own conversations.
  Mods that do need this Story Kit.
- 0.6.3: a bug-fix release. A mod's C# code can no longer close the game when
  it fails, a mod's saved data stays in its own campaign, wars in The Neutral
  Lens are kept in saves, and SMK and BepInEx mods load more reliably.
- 0.6.2: story mods' wars on the war map play in Sordland and The Neutral
  Lens too, not only in Rizia.
- 0.6.1: a war mod's own cities stay on the map after Load Last Checkpoint,
  and its own units get the game's mountain and fort bonuses.
- 0.6.0: mods made for MelonLoader, BepInEx 6 and the Suzerain Modding Kit
  run from StoryMods as they are (see MELONLOADER AND BEPINEX MODS).
- 0.5.0: translation mods can put the game into a language it doesn't have,
  right-to-left ones included. With several installed, pick one in
  StoryMods\.kit-settings.json, for example {"language": "Italian"}.
- 0.4.0: story mods can carry code, with their own settings in
  StoryMods\.settings, and can replace the game's pictures (portrait packs).
Mods made for older versions of the kit load as before. Every version's full
notes: github.com/wleeaf/suzerain-story-kit/releases

REQUIREMENTS
- Suzerain on Steam, game version 4.0 (tested with 4.0.0.1.218).
- Windows 10 or 11 (x64), or Linux / Steam Deck through Proton.
- A story mod may need a DLC; The Zille War needs Kingdom of Rizia.

INSTALL (WINDOWS)
1. Close the game. If you have MelonLoader or Zille War 3.1 installed, remove
   them first: see "IF YOU HAVE MELONLOADER OR ZILLE WAR 3.1" below.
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
On Steam Deck, do the install in Desktop Mode, then play in Game Mode.

CHECKING THAT IT WORKS
The main menu shows a small label in the top-left corner of the screen:
"Suzerain Story Kit @KIT_VER@" and your story mods by name and version (more than
two: their number). If a story mod failed to load or had problems, a second
line says so and points to StoryMods\load-report.json. If a story mod needs a
newer Story Kit than this one, it is not loaded, and a line says which
version it needs: update the kit to play it.
For the details, open KitLoader.log in the game folder after reaching the
main menu. It should contain "Mods are running." and, from ModKit Runtime,
"story mod(s) in" with the names of your story mods, then "Load report
written".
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

MELONLOADER AND BEPINEX MODS
Mods made for MelonLoader (0.6 and 0.7) or BepInEx 6 (IL2CPP) also go into
StoryMods, unchanged, as they come: unzip each into a folder of its own
there (for example StoryMods\SuzerainUnbound-v1.9.0), or drop its DLL in.
Don't install MelonLoader or BepInEx themselves (and remove them if you
have): the kit runs these mods in their place. A mod's settings file stays
in the mod's folder (BepInEx's .cfg files), or goes to StoryMods\UserData
(MelonLoader's MelonPreferences.cfg). The main menu's label counts them
("2 other mods"), and KitLoader.log and StoryMods\load-report.json say
which ones run and, for any that don't, why. Details: docs/other-mods.md
in the kit's source, github.com/wleeaf/suzerain-story-kit.

IF YOU HAVE MELONLOADER OR ZILLE WAR 3.1
If you have MelonLoader or Zille War 3.1 (The Zille War 1.5.0 for Suzerain
3.1) installed, remove them first. Neither works on Suzerain 4.0; the new
Zille War is a story mod for this kit, and your old saves carry over (see
YOUR SAVES). With the game closed:
- If the game folder has "Uninstall The Zille War.bat" (Windows) or
  "uninstall-the-zille-war.sh" (Linux / Steam Deck), run it. When it says
  you can delete the "moddingkit" save folder: don't.
- Otherwise delete these from the game folder, those that exist:
    version.dll, dobby.dll
    the MelonLoader, Mods, Plugins, UserData and UserLibs folders
    LICENSES\MelonLoader-LICENSE.md, LICENSES\SuzerainModdingKit-LICENSE.txt
    "README - The Zille War.txt"
Then install this kit as above. The Linux / Steam Deck launch option is the
same one.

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

UPDATING FROM AN EARLIER STORY KIT
Close the game and extract this zip into the game folder again, replacing
the files it asks about. Your story mods in StoryMods and your saves stay as
they are, and so does the Linux / Steam Deck launch option.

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
KitLoader and ModKit Runtime: MIT licence (KitLoader\licenses\
KitLoader-LICENSE.txt and ModKit-LICENSE.txt). ModKit Runtime includes
NVorbis (MIT licence, KitLoader\licenses\NVorbis-LICENSE.txt) to play story
mods' own music. Story mods come with their own terms: see each one's README.
KitLoader: Its licence and those of the libraries it uses
(Il2CppInterop, HarmonyX, MonoMod, Cpp2IL, MinHook and others) are in
KitLoader\licenses; the .NET runtime's licence and notices are in
KitLoader\dotnet. KitLoader and ModKit Runtime build reproducibly: the same
source gives the same files, byte for byte.
