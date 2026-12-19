# More Decree Slots

A Story Kit port of [More Decree Slots](https://www.nexusmods.com/suzerain/mods/8) by Fluffyalien1422 (ISC licence,
below), from MelonLoader and the Suzerain Modding Kit to the Story Kit API on Suzerain 4.0.

Sordland's one-time decree panel lets the player enact as many decrees as their decree power allows: 3 when it was
weakened, 3 normally and 5 when it was strengthened, by default. Change them (1 to 15) in
`StoryMods/.settings/more-decree-slots.json`.

This is the example of reaching past the API: the limit lives in the game's panel data, so the mod patches the game's
own `OneTimeDecreesPanel.Setup` with Harmony, as the original did. The patch code is the original's, nearly line for
line; MelonPreferences became `Settings`, SMK's `Variables` became `Vars`.

## Original licence

ISC License

Copyright (c) 2026 Shawn Bhumbla

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted,
provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
