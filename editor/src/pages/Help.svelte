<script lang="ts">
  import DocHead from '../components/DocHead.svelte';
</script>

<div class="page">
  <DocHead no="05" label="Help" />
  <h1>Help</h1>
  <p class="lead">Words used in the editor, and answers to common questions.</p>

  <h2>Words</h2>
  <dl>
    <dt>Mod</dt><dd>Your addition to the game: a folder in <code>StoryMods</code> that the game reads when it starts.</dd>
    <dt>Story</dt><dd>One of the game’s campaigns, such as Sordland or Rizia. A mod adds to one story.</dd>
    <dt>Conversation</dt><dd>A scene where characters talk and the player picks answers. Players open it from the map.</dd>
    <dt>Line</dt><dd>One thing a character says. The Narrator describes what happens.</dd>
    <dt>Choice</dt><dd>A moment where the player picks one of several options.</dd>
    <dt>Question menu</dt><dd>A choice the player comes back to after each answer, until they pick an option that leaves.</dd>
    <dt>Story memory</dt><dd>Things your mod remembers during a campaign: yes/no items and numbers.</dd>
    <dt>Game values</dt><dd>The game’s own memory, such as Authority, Budget, or whether a decision was made.</dd>
    <dt>Rule</dt><dd>A test, such as “Budget is at least 3”. Rules decide what plays and what the player sees.</dd>
    <dt>Change</dt><dd>Something that updates memory or a game value, such as “Budget goes down by 2”.</dd>
    <dt>Turn and step</dt><dd>The game moves in turns, and each turn in steps. Each step opens a few things on the map.</dd>
    <dt>Event</dt><dd>One of the game’s own conversations, decisions or bills. You place yours next to one of them.</dd>
    <dt>Map place</dt><dd>Where a conversation’s icon sits on the map.</dd>
    <dt>Runtime</dt><dd>The small mod (<code>ModKit.Runtime.dll</code>) that loads story mods into the game.</dd>
    <dt>MelonLoader</dt><dd>The free tool that lets the game load mods such as the runtime.</dd>
    <dt>Load report</dt><dd>The file <code>StoryMods/load-report.json</code>, written at every start, that says what loaded.</dd>
  </dl>

  <h2>Questions</h2>
  <div class="qa">
    <section><h3>Where is the game folder?</h3>
      <p>In Steam, right-click Suzerain → Manage → Browse local files.</p></section>
    <section><h3>Where is my work saved?</h3>
      <p>In this browser, automatically. Clearing your browser data deletes it, so download your mod now and then (Test in game, step 2). The zip includes <code>project.modkit.json</code>, which you can open again from the Write page.</p></section>
    <section><h3>Can I work on two mods?</h3>
      <p>One at a time. Download the current one, then start a new mod from the Write page. Open the old one again with its project file.</p></section>
    <section><h3>The game updated and my lists look wrong.</h3>
      <p>Start the game once so it writes a fresh <code>game-index.json</code>, then connect again in Set up, step 4.</p></section>
    <section><h3>My conversation doesn’t appear.</h3>
      <p>Follow step 4 on <a href="#/test">Test in game</a>. The usual causes are a doubled folder, an old save, or a rule that was false.</p></section>
    <section><h3>Can I break my saves?</h3>
      <p>A campaign saved with your mod may refer to your conversations and memory. If you remove the mod, that campaign continues without them. Keep the mod installed for campaigns you started with it.</p></section>
    <section><h3>Is this made by Torpor Games?</h3>
      <p>No. Suzerain is made by Torpor Games. This is an unofficial fan tool, not endorsed by them. It includes no game files: everything it knows about the game comes from your own copy.</p></section>
  </div>
</div>
<style>
  dl { display: grid; grid-template-columns: 11.5rem 1fr; gap: 0; margin: 1rem 0 0; border-top: 1px solid var(--line-2); }
  dt, dd { padding: .7rem 0; border-bottom: 1px solid var(--line); }
  dt { font-family: var(--display); font-weight: 600; font-size: 1.05rem; padding-right: 1rem; }
  dd { margin: 0; color: var(--ink-2); }
  .qa { display: grid; grid-template-columns: 1fr 1fr; gap: .9rem; margin-top: 1rem; }
  .qa section { background: #fffcf5; border: 1px solid var(--line); border-radius: 10px; padding: 1rem 1.15rem 1.05rem; box-shadow: var(--shadow); transition: border-color .2s, box-shadow .2s; }
  .qa section:hover { border-color: var(--line-2); box-shadow: var(--shadow-lift); }
  .qa h3 { margin: 0 0 .35rem; font-size: 1.08rem; display: flex; gap: .5rem; }
  .qa h3::before { content: "Q."; font-family: var(--mono); font-size: .72rem; font-weight: 600; color: var(--red); padding-top: .32rem; letter-spacing: .05em; }
  .qa p { margin: 0; color: var(--ink-2); font-size: .97rem; }
  @media (max-width: 760px) { .qa { grid-template-columns: 1fr; } }
  @media (max-width: 640px) { dl { grid-template-columns: 1fr; } dt { border-bottom: none; padding-bottom: 0; } }
</style>
