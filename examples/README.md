# Examples

Story mods, most of them ports of community mods made for MelonLoader, SMK or BepInEx, so you can see how the same
thing is done with the Story Kit. Copy a folder into `StoryMods` in your game folder to play it, or open it in the
editor to read and change it.

| Mod | What it shows |
| --- | --- |
| [early-loan](early-loan) | Decisions in data, and code that decides when they show (`Story.StepStarted`, `Story.Enable`) and adds an effect with a condition (`Story.DecisionFinished`, `Vars`). |
| [better-call-beatrice](better-call-beatrice) | Opening the game's own events by setting the variables that gate them, every time the step is checked (`Story.StepEvaluating`); `Settings` for switches. |
| [more-decree-slots](more-decree-slots) | Reaching past the API: a Harmony patch on the game's own panel, as a MelonLoader mod writes it. |
| [speech](speech) | `Story.LineShown` for every line with its speaker, `Keys` in `Update`, and Windows' own speech through COM. |
| [reason-about-reforms](reason-about-reforms) | No code: game conversation edits that add lines and menus at the game's own failure points ("add lines before" a jump, "after" a line or a condition), continuing at the game's lines, ported from SMK hooks by articy id. |
| [investigate-everyone](investigate-everyone) | No code: an option added to five of the game's menus at once, with a rule and changes, and edits that wait on a rule ("these edits apply only while") to re-route the game's scenes. |
| [unbound](unbound) | A large BepInEx mod ported feature by feature: Harmony patches on the game's camera, popups and text, `Keys`, `Settings` switches for every feature, and Discord's local pipe spoken without any DLL. |
| [variable-desk](variable-desk) | A window over the game listing the story's variables to change (`Vars.Names`); past the API, a Unity component of its own drawing with Unity's immediate-mode GUI. Our own take on what the Bag of Tricks cheat menu does. |

[hello](hello) is older and has no code: a conversation and a variable in data, the smallest story mod.

Every example with code compiles against the game in the kit's tests (`tests/CodeTest`, `dotnet run -- examples <game>/KitLoader`)
and was played in the game before release. The original mods' licences are in each folder's README.
