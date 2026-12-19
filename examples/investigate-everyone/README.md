# Investigate Everyone

A Story Kit port of [Suzerain Investigate Everyone](https://www.nexusmods.com/suzerain/mods/16) by Arbitality (MIT
licence, below), from MelonLoader and the Suzerain Modding Kit (Suzerain 3.1) to a story mod for Suzerain 4.0. It has
no code: three game conversation edits, made in the editor (open `project.modkit.json` there to read or change them).

In Sordland, when the Anti-Corruption Police or the Secret State Service reports on its investigation in Turn 7
(`Turn07_A_ResultsMeeting`), its menu has one more answer: *"Actually, we need to do more. Investigate the Old Guard,
the Oligarchs, and the opposition. Bring me the details later, that will be all."* It turns on all three focuses
(`Turn07_Investigate_OldGuard`, `_Oligarchs`, `_Opposition`) and the service's three journal entries, and goes on to the
game's own close of the meeting.

- **Turn 8** (`Turn08_SnO_GendarmerieDispute`, where the game files the investigation reports): with all three focuses
  on, the service's Old Guard and Oligarch reports are filed as well, then the game's own opposition branch files the
  PFJP and NFP reports as it does (or only the PFJP's, if the NFP investigation was stopped).
- **Turn 9** (`Turn09_A_CampaignAndInvestigations`): Lucian goes through the Old Guard results, then, after a short
  narrator line, the Oligarchs', then the opposition's, each the game's own scene with its own conditions and choices.

The answer shows only while exactly one of the two services exists (as in the original); the Turn 8 and Turn 9 edits
apply only while all three focuses are on, so a game that didn't choose the answer plays as the game wrote it.

## How it was ported

The 3.1 mod hung SMK nodes off PixelCrushers dialogue entries by articy id; Suzerain 4.0 keeps those ids as the ids of
its flow nodes, so every place the original named exists in 4.0. 3.1 had the Turn 7 menus in a separate conversation
(`SecurityDecisions`); in 4.0 they are a part of `Turn07_A_ResultsMeeting`.

| 3.1 (SMK) | 4.0 (game conversation edit) |
| --- | --- |
| Turn 7: ten condition-gated player nodes (ACP and SSP, on each of the five investigation menus), with a Lua script | Two "add an option to the menu after this" edits, each on all five menus, with a rule and changes |
| Turn 8: a high-priority narrator node ("Another matter was already waiting.") on the police check, setting all four of the service's reports, then on to the service's check | "Add lines after this" on the ACP check and on the SSP check, where they hold: a change step, no line |
| Turn 9: three high-priority narrator nodes: into the Old Guard results, from the Old Guard results' end to the Oligarchs', from theirs to the opposition's | "Add lines before this" on the two jumps that end the Old Guard and Oligarch results: the narrator's line, then the next results |

Changed or left out, and why:

- **Turn 8's line.** The narrator's "Another matter was already waiting." stood at the end of the Gendarmerie dispute
  only to carry the script; 4.0 runs changes without a line, so it is left out.
- **Turn 8's PFJP and NFP reports.** The original set them itself, also when the NFP investigation had been stopped.
  The port leaves them to the game's opposition branch, which the flow reaches anyway, so a stopped NFP investigation
  files no NFP report.
- **Turn 9's first route** (into the Old Guard results). In 4.0 the game's own check already goes there first when
  the Old Guard focus is on, which it is, so the extra line would only have been said before Lucian's first line.

## How it was tested

The editor's compiler (through `release/export-mod.ts`) ran every edit on the game's conversations from the dialogue
index: 0 errors, 0 warnings. Then two headless runs of Suzerain 4.0.0.1.220 with Story Kit 0.4.0, from a Sordland
Turn 7 save of a campaign with the Anti-Corruption Police that had investigated the Old Guard in Turn 5, replaying the
conversations with the playtest driver:

- Load report (both runs): `investigate-everyone → conversation edits: 6/6 applied, 6 in the running game`.
- Turn 7: the Old Guard menu (`0x0100000300050859`) offered the new answer beside the game's two; choosing it went on
  to the game's close of the meeting (`0x0100000300051699`). Afterwards `Turn07_Investigate_OldGuard`, `_Oligarchs` and
  `_Opposition` and the three `Journal_Turn07_Results_Investigate…_ACP` entries were true, `Turn07_Investigate_Dropped`
  false.
- Turn 8, the Gendarmerie dispute played through: all four `Report_Turn08_ACP_Investigated_…` reports (OldGuard,
  Oligarchs, PFJP, NFP) were true afterwards; before, all were false.
- Turn 9, the election speech briefing: the Old Guard results, then "Another matter was already waiting." and the
  Oligarch results (`0x0100000E00009BF8`), then the same line and the opposition results (`0x0100000E00009BFF`), then
  the game's own rally.

The SSP route uses the same edits with the SSP's names; this campaign had the ACP, so the SSP route was checked by the
compiler only. The player's saves were checked unchanged before and after each run.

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
