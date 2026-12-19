# Suzerain Unbound

A Story Kit port of [Suzerain Unbound](https://github.com/KawaiiFiveO/SuzerainUnbound) by OneHalf (MIT licence,
below), from a BepInEx 6 plugin to the Story Kit on Suzerain 4.0. It is a bundle of quality-of-life, accessibility and
cheat patches; this port keeps every one that can work in a story mod, each with the same default as the original.

| Feature | Default | What it does |
| --- | --- | --- |
| Fast Dialogue | on | Text appears at once (no typewriter, no fade-in), and holding `LeftCtrl` fast-forwards a conversation, read or not. |
| Read All Reports | on | `F1` marks every waiting map report as done, `F2` marks this turn's news articles as read; a message at the top right says how many. |
| Run In Background | muted | The game keeps running at full speed when you Alt-Tab; `muted` also mutes it meanwhile, `unmuted` doesn't, `disabled` is the game's own behaviour. |
| Yes I'm Sure | skipIngame | The "Are you sure?" popups of decisions, decrees, assignments, war production and the new-game screens confirm themselves (not the decree counsel one: that is a real choice). `skipAll` also skips apply settings, back to menu, quit and load checkpoint. |
| Fix Camera Edge Pan | stopAtEdge | The map stops panning when the mouse is on another monitor or the game isn't the active window; `disabled` switches edge panning off. |
| Dota Camera | on | Drag the map with the middle mouse button too. |
| Wide Angle Lens | on, x1.5 | The camera zooms out further on every map. |
| Discord Rich Presence | on | Your Discord status says what you are doing in the story, as Steam's does. |
| Colour-blind palette | vanilla | `blueOrange`, `okabeIto`, `ibm`, `tritanopia` or `graves` for situation severity, the top bar's coloured stats and the portrait meter. |
| Text Hook | disabled | Each line on screen to LunaTranslator's network service, to the clipboard, or both, for translation and text-to-speech tools. |
| Torpor Mode Unlock (cheat) | off | Torpor Mode can be switched off in a new game, as if the story had been finished once. |
| Force Achievements (cheat) | off | Steam achievements unlock even with Torpor Mode off. |
| Strange counters | on | Counts the popups skipped, lines fast-forwarded and reports read, with a rank for each, in the log. |

Change them in `StoryMods/.settings/unbound.json` (written at the first start with a label for each, and the options of
each choice) and start the game again. Keys are Unity Input System names (`LeftCtrl`, `F1`, `Insert`, ...); any key
works, not only the original's list. A value that doesn't fit falls back to the default, with a line in `KitLoader.log`.

## How it was ported

- **Settings.** BepInEx's `ConfigFile` became `Settings`: its enums are `Settings.Choice`, its keys `Settings.Key`,
  both checked by the kit. Its `ManualLogSource` became `Log`. The Strange counters are in the settings file too, as
  they were in the config file; `Settings.Set` changes them as they count, and the kit writes the file.
- **No MonoBehaviours.** The original injected four. The dialogue skipper and the read-all keys run from `Update()`
  (`Keys.Held` / `Keys.Pressed`); the background mute, which got `OnApplicationFocus`, listens to `Game.FocusChanged`;
  the read-all message, drawn by an `OnGUI`, is `Ui.Notice`.
- **Text Hook** takes its lines from `Story.LineShown`, which already has the game's variables filled in, and leaves out
  the lines the game skips by itself (Skip Read Text) with `line.AutoAdvanced`, where the original patched the
  conversation handler.
- **Discord Rich Presence** no longer needs `DiscordRPC.dll` and `Newtonsoft.Json.dll`: Discord's local protocol (a named
  pipe with JSON frames) is spoken directly with .NET's own pipes and `System.Text.Json` (`Discord.cs`), so the mod ships
  no library. Discord must run on the same computer, as before.
- **Yes I'm Sure** reads the decree popup's counsel flag by name (the Story Kit's interop names the compiler's display
  class), where the original read it at raw memory offsets.
- **The rest** reaches past the API (see "Past the API" in [docs/code.md](../../docs/code.md)): Harmony patches on the
  game's panels, camera, input and text animator, as the original wrote them. They hold no `try`/`catch`: the kit
  fences each patch as it compiles the mod, so one that throws lets the game's code run and counts as the mod's error.
  Each feature's patches are applied on their own, so a feature whose patch no longer fits a game update is left out
  with a line in `KitLoader.log`; the others go on.

## Left out

- **Skip Splash.** It sets a flag in `PersistenceManager.Awake`, at the very start of the game. A story mod's code starts
  after the game's database is loaded, when the splash screen is already over, so there is nothing left to skip.
- **Custom Asset Loader.** It redirected the game's asset bundle files to replacements in an `AssetMods` folder. That is
  a loader for other mods, and from a story mod it would come too late: by the time the code starts, the game has
  loaded its database and the bundles it opened on the way, so some replacements would take and others silently
  wouldn't. A story mod brings its own pictures in `images/` instead (the Story Kit's asset hook serves them, as
  `mod:<mod>/<name>`, wherever the game loads a picture by name: portraits, news, map places, units).
- **The stale-install warning** looked for an older copy of the plugin in `BepInEx/plugins`; there is no such folder here.

## Original licence

The MIT License (MIT)

Copyright © 2026 OneHalf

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
