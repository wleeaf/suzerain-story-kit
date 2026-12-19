# Better Call Beatrice

A Story Kit port of [Better Call Beatrice](https://www.nexusmods.com/suzerain/mods/14) by Arbitality (MIT licence,
below), from MelonLoader and the Suzerain Modding Kit (Suzerain 3.1) to the Story Kit API on Suzerain 4.0.

Two of Sordland's Rumburg events, made available:

- **Turn 9:** Rumburg's reparations proposal (the peace summit) is always on the table.
- **Turn 10:** the Queen of Rumburg calls, unless war on Rumburg was declared.

Each can be switched off in `StoryMods/.settings/better-call-beatrice.json`. The events themselves are the game's own;
the mod only sets the variables that gate them (`Vars`), before every check of the step (`Story.StepEvaluating`).
The original was two DLLs and about 150 lines; this is one file of 30.

Played in Sordland from a Turn 9 save: the reparations proposal opened at step 7, and in Turn 10 the Queen called
(step 5) in a game where war on Rumburg wasn't declared.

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
