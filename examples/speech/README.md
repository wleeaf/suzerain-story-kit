# Speech

A Story Kit port of [Suzerain Speech Mod](https://www.nexusmods.com/suzerain/mods/13) by Arbitality (MIT licence,
below), from MelonLoader to the Story Kit API on Suzerain 4.0.

Every line of a conversation, narration or the prologue is read aloud by a Windows voice: the narrator's voice for the
narrator and the player's thoughts, one voice for women and one for men (the original's list of who is who, in
`code/Voices.cs`). F8 stops the speech. Voices, speed, volume, the key and whether the player's own lines are read are
in `StoryMods/.settings/speech.json`; a voice is chosen by part of its name, as Windows lists them under
Settings > Time & language > Speech.

How it is built: `Story.LineShown` gives each line with its speaker (the name in the game's data) and its text;
`Keys.Pressed` in `Update` stops it; `Settings` replaces MelonPreferences. Windows' speech is its COM object
SAPI.SpVoice, reached by name, so the original's native helper DLL isn't needed. On Linux and the Steam Deck (Proton)
Windows' speech is only partly there (Wine's SAPI answers "not implemented"), so nothing is read and the log says so.

Tested: under Proton, the mod starts, finds speech unusable, says so once and stays out of the way. Reading aloud on
Windows goes to the same speech engine (SAPI) as the original's native helper, through its COM interface, but we
have no Windows machine to hear it on: if it
doesn't speak for you, the line in `KitLoader.log` that starts with `[speech]` says why.

## Original licence

MIT License

Copyright (c) 2026 Arbitality

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
