# Reason About Reforms

A Story Kit port of [Suzerain Reason About Reforms](https://www.nexusmods.com/suzerain/mods/15) by Arbitality (MIT
licence, below), from MelonLoader and the Suzerain Modding Kit (Suzerain 3.1) to a story mod for Suzerain 4.0. It has
no code: three game conversation edits, made in the editor (open `project.modkit.json` there to read or change them).

In Sordland, the negotiations over the constitutional reform can be argued back where they used to end:

- **Gloria Tory** (Turn 4, `Turn04_A_ConvinceGloria`), at eight places: the 3 % threshold ultimatum, the promise
  neither side will give, the honorary member clause, her objection to the whole proposal, her Supreme Court seat, the
  President's powers, the other clauses, and the Benfi Festival speech. Instead of ending the talk, she gives you one
  more chance and a menu: two persuasive answers go on to the game's own continuation (the negotiation goes on, her
  support, or the end of the Benfi question with Monica still speaking), a blunt refusal and a hostile answer go to the
  game's own failure, as before.
- **Albin Clavin** (Turn 4, `Turn04_A_ConvinceAlbin`), at three places: after you end the meeting, after you refuse him
  the vice presidency, and after you call off the cheque. Two political arguments and a sharper threat bring him round
  to the game's own "I will support the proposal" and its ending; one answer still ends the talk in failure.
- **Isabel Edmonds** (Turn 7, `Turn07_A_ConvinceIsabel`): when the dinner ends below the opinion she needs, one short
  narrator line, then the game's own convinced ending (her support, the journal entry).

The new lines are the original author's, with a few slips of grammar corrected. The mod sets no memory items of its
own: what follows each answer is the game's, so the reform clauses and their consequences are the game's.

## How it was ported

The 3.1 mod hung SMK nodes off PixelCrushers dialogue entries by articy id. Suzerain 4.0 keeps those ids as the ids of
its flow nodes, so every place the original named exists in 4.0, in the same spot of the same conversation:

| 3.1 (SMK) | 4.0 (game conversation edit) |
| --- | --- |
| Gloria: a hook in "override" mode on the jump to her failure (its links replaced) | "Add lines before this" on that jump: Gloria's line and the menu; a persuasive answer continues at the game's line the original named, a failing one runs on into the jump, so it fails as the game does |
| Albin: an override on his last line before the failure | "Add lines after this" on that line; failing answers go on to the game's own jump to the failure |
| Isabel: an override on the failure journal step (it set the failure journal, then the convinced one) | "Add lines after this" on the opinion check, where it doesn't hold: the narrator's line, then the convinced journal step. The failure journal entry is no longer written as well |

Each edit stores the node's id and fingerprint, never the game's text; if a game update changes one of these nodes,
the Story Kit skips that edit and says so in its load report.

Left out:

- **The three switches** (MelonPreferences `GloriaEnabled`, `AlbinEnabled`, `IsabelEnabled`). A story mod has no
  settings file without code. To leave a character out, delete that item in the editor and export the mod again.

Nothing of the conversations themselves was left out: all twelve places exist in 4.0.

## How it was tested

The editor's compiler (through `release/export-mod.ts`) ran every edit on the game's conversations from the dialogue
index: 0 errors, 0 warnings. Then one headless run of Suzerain 4.0.0.1.220 with Story Kit 0.4.0, from a Sordland
Turn 4 save whose draft has the 3 % threshold, replaying the conversations with the playtest driver:

- Load report: `reason-about-reforms → conversation edits: 12/12 applied, 12 in the running game`.
- Gloria, with the save's own draft: refusing to give up the threshold led to the new "One last chance, Mr.
  President…" and its four answers; "At ten percent…" brought her reply, then the game's line the original continues at
  (`0x0100000300026B16`), her Supreme Court request and her support. Afterwards `Reform_Gloria_Convinced` and
  `Journal_Turn04_Reforms_ConvincedGloria` were true.
- Gloria again, with Monica's Benfi speech planned: insisting on the speech led to the new "If you insist on keeping
  her on that stage…" menu; the hostile answer brought her reply, then the game's own failure (hub
  `0x01000003000265F2`); `Journal_Turn04_Reforms_FailedToConvinceGloria` true.
- Albin, refusing him the vice presidency: the new "Then I misread the invitation…", "Deliver the vote…",
  "Indispensable… That is music to my ears.", then the game's convinced line (`0x010000030002E15B`) and ending;
  `Reform_Albin_Convinced` and `Journal_Turn04_Reforms_ConvincedAlbin` true.
- Isabel, her opinion set to -10 before the dinner (-11 at the end): "After a brief pause, she continued.", then the
  game's convinced step (`0x0100000600097664`) and her support; `Journal_Turn07_Isabel_Convinced` true,
  `Journal_Turn07_Isabel_Failed` false.

The player's saves were checked unchanged before and after the run.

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
