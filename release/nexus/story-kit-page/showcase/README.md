# The Silent Bell: the Nexus page's showcase mod

A small story mod made for the Story Kit's Nexus page, so the gallery can show what the kit does, in the game, next to
the editor's forms. It is fan-made, set on turn 1 of Kingdom of Rizia, and uses none of The Zille War's story.

The cathedral bell of Porte Drazon cracked at King Valero's funeral. In Hugo's political overview (a conversation of
the game), the line before the "How have you been?" menu is rewritten to mention it, and the menu gets a new answer:
"Why is the cathedral bell still silent?". Paying for the bronze costs 1 Budget and opens the rest:

| Kind | What | Internal name |
|---|---|---|
| Game conversation edit | two lines rewritten, one answer added to the menu after them | `TheSilentBell_HugosOverview` |
| Map place | the Drazon Bell Foundry, next to Porte Drazon | `TheSilentBell_TheBellFoundry` |
| Conversation | The Bellfounder, on that place, right after Hugo's overview | `TheSilentBell_TheBellfounder` |
| News article, with a picture | A New Voice for the Cathedral (Royal Herald) | `TheSilentBell_ANewVoiceForTheCathedral` |
| Report | The Mould Is Ready | `TheSilentBell_TheMouldIsReady` |
| Codex entry, with a picture | The Great Bell of Porte Drazon | `TheSilentBell_TheGreatBell` |
| Decree | Ring the Bells for the New Reign | `TheSilentBell_RingTheBells` |

## Files

- `build.ts`: the mod, written as the editor's project (the same data the website keeps), compiled with the editor's
  own compiler and exporter. It checks the fingerprints of the game lines it edits.
- `project.modkit.json`: the project it writes. Open it on storykit.wleeaf.dev (Write, "Open a mod's zip or project
  file") to see every part in its form.
- `the-silent-bell-1.0.1.zip`: the mod as the editor's Download gives it. Extract it into the game folder's
  `StoryMods` (it holds the `the-silent-bell` folder), with the Story Kit installed.
- `playtest/`: the `.playtest.json` files of the screenshot runs: `before.json` (the game without mods), `after.json`
  (the whole mod, then the news, report, codex entry and decree panels), `place.json` (the foundry's map place),
  `news.json` (1.0.1: the newspaper again).
- `art/`: the two pictures. `bell_foundry.png` (map place and codex entry) is drawn in SVG (`art.html`) and rendered
  with `render-art.mjs`. `new_bell.png` (the news article) is made from a public-domain photograph by `photo.py`. No
  AI-generated art.

## Credits

The news picture is "Casting the Suffrage 'Liberty Bell' at Troy", Bain News Service, 1910s (glass negative).
Library of Congress, Prints and Photographs Division, George Grantham Bain Collection: https://lccn.loc.gov/2014698748.
Licence: public domain; the Library of Congress lists no known restrictions on publication. Copy used:
https://commons.wikimedia.org/wiki/File:Casting_the_Suffrage_%22Liberty_Bell%22_at_Troy_LCCN2014698748.jpg.
`photo.py` crops it to 16:9 around the casting pit, paints the foundry's name out of its sign, levels the contrast and
tones it to newsprint (960x540 PNG, the size the editor suggests for news pictures: about 16 by 9). The mod carries the
same credit in `CREDITS.txt`.

## Versions

- 1.0.1: the news picture is the photograph above instead of an SVG engraving; `CREDITS.txt` added. The rest is
  unchanged.
- 1.0.0: first version.

## Rebuild

    node --experimental-strip-types build.ts <StoryMods/game-index.json> <StoryMods/dialogue-index-StoryPack_Rizia.json> <out dir>

The index files come from a game started once with the kit (version 4.0.0.1.218 here).

## How the screenshots were taken

Headless runs of the game (`tools/run-headless.sh`) in a reflink copy of the game folder with only this mod in
`StoryMods`, and the kit's own test prefix, so no player saves or mods were touched. "Before" is the same run with
`"noMods": true`. The menu shots came from a local build of ModKit.Runtime whose playtest harness also photographs a menu
once its options are on screen (the released harness photographs it a moment earlier); nothing else differed.
