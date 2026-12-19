# Variable Desk

F10 opens a desk over the game: the story's variables, filtered as you type (every word must appear in the name), each
with its value. Change a value and press Set; a true/false stays true/false and a number stays a number. Changes are
the game's own variables, so they are saved with the game: back up a save you care about first.

Settings (`StoryMods/.settings/variable-desk.json`): the key, whether the desk opens by itself when a game starts, and
what it looks for when it opens.

It does what the community's Bag of Tricks cheat menu does at its core; that mod publishes no source or licence, so this
one is written from scratch, as an example of two things:

- `Vars.Names` lists the declared variables, `Vars.Get` and `Vars.Set` read and write them;
- reaching past the API for a window: the API has none, so `code/VariableDesk.cs` registers a small Unity component of
  its own with the game's runtime (`ClassInjector.RegisterTypeInIl2Cpp`) and draws with Unity's immediate-mode GUI in
  its `OnGUI`.
