# Nexus Mods page: Suzerain Story Kit

Everything for the kit's Nexus page, made here and not uploaded anywhere.

| file | what |
|---|---|
| `fields.txt` | every field of the page (name, summary, category, tags, file, changelog, requirements, permissions, source), the image upload order with captions, and the placeholders to fill |
| `description.bbcode` | the description, Nexus BBCode; `{IMG:name}` and `{URL:name}` are swapped for the real URLs after upload (list in `fields.txt`) |
| `preview.html` | a local mock-up of the page in Nexus's dark theme (open it in a browser) |
| `images/` | header (2600x744 and 1300x372), main image (1920x1080), `gallery/` (1920x1080 JPG), `sections/` (description headers, 1800x220 PNG), `contact-sheet.png` |
| `src/` | the sources: HTML/CSS pages rendered with Playwright (`render.mjs`), the screenshots they frame (`shots/`), the fonts the website uses (OFL), `fields.json`, `gallery.json`, `sections.json`, and `build-page.py` (preview, fields.txt, contact sheet) |
| `showcase/` | The Silent Bell, the small story mod the first five gallery images come from: its build script, project file, zip (an optional file on the page), pictures and playtest configs; see its README |

Rebuild: `cd src && node render.mjs && python3 build-page.py` (Chrome, playwright-core, Python 3 with Pillow).

The look is the website's own: its teal, its type (Libre Franklin, Courier Prime) and the kit's seal (the same
guilloche as `editor/src/components/Seal.svelte`). No Torpor Games logos or key art are used as branding; the game
appears only in the in-game screenshots. No image on the Nexus page is AI-generated. The KitLoader icon (`src/kitloader-icon.png`), used only in the KitLoader README banner and the GitHub social previews (`images/readme/`, rendered from `kitloader-header.html` and `social.html`), was made with an AI image model (Nano Banana, through Google Flow).

Screenshots: the website's from https://storykit.wleeaf.dev (Playwright, a fresh browser profile, the game index of
Suzerain 4.0.0.1.218 connected, the lesson examples added with "Try it"); the game's from headless runs of
`tools/run-headless.sh` at 1920x1080 in a copy of the game folder (a btrfs reflink copy holding only the Story Kit
and The Zille War 2.0.0, so the player's game folder and `StoryMods` were never touched) with the isolated test prefix.
