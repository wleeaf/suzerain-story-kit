# Early Loan

A Story Kit port of [Suzerain Early MFI Loan](https://www.nexusmods.com/suzerain/mods/12) by Arbitality (MIT licence,
below), from MelonLoader and the Suzerain Modding Kit (Suzerain 3.1) to the Story Kit API on Suzerain 4.0.

In Sordland, Turn 3 offers the MFI loan the base game only offers in Turn 9: +2 government budget, -2 Sollist, and -3
public opinion unless the media is censored or biased. If it was taken, Turn 9 offers to repay it.

How it is built, as an example of data and code together:

- `data/DecisionData.json` holds the two decisions with their options, and each option's instruction does the effects
  the game's own script can say (the budget, Sollist, the MFI flags). `data/_Variables.json` declares the mod's four
  flags, and `data/_StoryPacks.json` adds their family (`EarlyLoan`) to Sordland's, so the game keeps them in saves.
- `code/EarlyLoan.cs` (30 lines) decides when each decision shows (`Story.StepStarted`, `Story.Enable`) and adds the
  one effect with a condition (`Story.DecisionFinished`, `Vars`). The original needed about 260 lines, partly to add
  options at run time and to apply every effect in code.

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
