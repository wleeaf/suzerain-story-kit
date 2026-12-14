<script lang="ts">
  import DocHead from '../components/DocHead.svelte';
</script>

<div class="page">
  <DocHead no="5" label="Reference: terms and questions" />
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
    <dt>Mod loader</dt><dd>The tool that lets the game load mods such as the runtime: <b>MelonLoader</b>, free and widely used, or <b>KitLoader</b>, the Story Kit’s own. Only one can be installed at a time; story mods work the same on both.</dd>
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
  dl { display: grid; grid-template-columns: 12rem 1fr; margin: 1rem 0 0; border: 1px solid var(--rule); background: #ffffff4d; counter-reset: t; }
  dt, dd { padding: .65rem .9rem; border-bottom: 1px solid var(--rule-2); }
  dt { font: 700 1rem/1.5 var(--type); color: var(--typed); border-right: 1px solid var(--rule-2); counter-increment: t; display: flex; gap: .6rem; }
  dt::before { content: counter(t, decimal-leading-zero); font: 600 .72rem/2 var(--caps); letter-spacing: .08em; color: var(--form); }
  dd { margin: 0; color: var(--text-2); }
  dt:last-of-type, dd:last-of-type { border-bottom: none; }
  dl > :nth-child(4n+1), dl > :nth-child(4n+2) { background: #ffffff40; }
  .qa { display: grid; grid-template-columns: 1fr 1fr; gap: 0; margin-top: 1rem; border-left: 1px solid var(--rule); border-top: 1px solid var(--rule); counter-reset: q; }
  .qa section { counter-increment: q; position: relative; border-right: 1px solid var(--rule); border-bottom: 1px solid var(--rule); padding: 1.7rem 1.15rem 1.05rem; background: #ffffff40; transition: background-color .2s; }
  .qa section:hover { background: #ffffffb0; }
  .qa section:last-child:nth-child(odd) { grid-column: 1 / -1; }
  .qa section::before { content: "Question " counter(q); position: absolute; left: 1.15rem; top: .55rem; font: 700 .7rem/1 var(--caps); letter-spacing: .16em; text-transform: uppercase; color: var(--form); }
  .qa h3 { margin: 0 0 .35rem; font-size: 1.08rem; }
  .qa p { margin: 0; color: var(--text-2); font-size: .98rem; }
  @media (max-width: 760px) { .qa { grid-template-columns: 1fr; } }
  @media (max-width: 640px) { dl { grid-template-columns: 1fr; } dt { border-right: none; border-bottom: none; padding-bottom: 0; } }
</style>
