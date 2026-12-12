<section class="help">
  <h2>How it works</h2>
  <p>This editor runs entirely in your browser. Nothing you write is uploaded anywhere.</p>
  <ol>
    <li><b>Install the runtime.</b> Put MelonLoader and <code>ModKit.Runtime.dll</code> in the game's <code>Mods</code> folder.</li>
    <li><b>Start the game once.</b> The runtime writes <code>StoryMods/.kit/game-index.json</code>: the characters, places,
      variables and turn schedule of <i>your</i> copy of the game. The editor reads it to fill its lists and check your work.
      No game files are included with the kit.</li>
    <li><b>Write.</b> Add conversations, place them in a turn, write lines and choices, and use variables to remember what
      the player did. The preview plays a conversation with the game's own flow rules.</li>
    <li><b>Export.</b> Download the zip and unpack it into <code>Suzerain/StoryMods/</code>, or save straight into that folder.
      Start the game: the runtime merges your mod and writes <code>StoryMods/load-report.json</code> with anything it could not use.</li>
  </ol>
  <h3>Expressions</h3>
  <p>Conditions and changes use the game's own notation:</p>
  <pre>RiziaDLC.Resources_Budget >= 3 && !MyMod.MetHugo
MyMod.MetHugo = true;
MyMod.Favours += 1;</pre>
  <p>Type two letters in an expression field to get suggestions from the game's variables and functions.</p>
  <h3>Placing a conversation</h3>
  <p>The game runs in turns, and each turn in steps. "Alongside" puts your conversation in the same step as a story fragment
    you pick; "before" and "after" make a new step for it. A conversation with no map token will not show on the map.</p>
  <p class="fine">Suzerain is a trademark of Torpor Games. This is an unofficial fan tool, not made or endorsed by Torpor Games.</p>
</section>

<style>
  .help { max-width: 46rem; line-height: 1.55; }
  li { margin-bottom: .5rem; }
  pre { background: var(--card); padding: .7rem; border-radius: 6px; font-family: var(--mono); font-size: .85rem; }
  .fine { color: var(--muted); font-size: .8rem; margin-top: 2rem; }
</style>
