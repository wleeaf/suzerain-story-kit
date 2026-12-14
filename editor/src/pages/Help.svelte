<script lang="ts">
  import DocHead from '../components/DocHead.svelte';
</script>

<div class="page">
  <DocHead no="5" label="Reference: how to, terms and questions" />
  <h1>Help</h1>
  <p class="lead">How to do the common things, the words used in the editor, and answers to common questions.</p>

  <h2>How do I…</h2>
  <div class="qa how">
    <section><h3>Make something happen on a certain turn?</h3>
      <p>In a rule (“Only available if”, “Publish when”, …), click <b>+ Add a test</b>, pick <b>Turn number</b> and choose <b>is</b> or <b>is at least</b> and the turn. To place a conversation or a decision in a turn, use <b>When and where</b>: type “turn 3” to see that turn’s events.</p></section>
    <section><h3>React to a decree the player signed?</h3>
      <p>In a rule, click <b>+ Add a test</b> and type the decree’s name, then pick <b>Decree signed: …</b>. The editor adds a yes/no memory item and a small game decree edit that sets it when the player signs the decree.</p></section>
    <section><h3>Read or change Authority, Budget or Energy?</h3>
      <p>Pick them by name in any rule or change; the story’s key numbers come first in the list. A change of 1 to 3 is what the game’s own choices usually give or take.</p></section>
    <section><h3>Change a line of one of the game’s conversations?</h3>
      <p>Under <b>Game conversation edits</b>, click <b>+ New game conversation edit</b>. Pick the conversation, or find it by typing a few words of the line under <b>Or find a line</b>. Click the line, then <b>Replace the text</b>. <a href="#/learn/convedit">Lesson</a></p></section>
    <section><h3>Add an answer to one of the game’s menus?</h3>
      <p>In a game conversation edit, click one of the menu’s answers (▸ You), or the line just before the menu, then <b>Add an option</b>. Write its button text and what follows. <a href="#/learn/convedit">Lesson</a></p></section>
    <section><h3>Find a character, place or game value?</h3>
      <p>Every box that asks for one is a list: click it and type part of a name. You never need to type the game’s internal names; the list shows them in small print if you want them.</p></section>
    <section><h3>Put my mod in the game and test it?</h3>
      <p>Download the zip (Write, at the bottom of the overview, or <a href="#/test">Test in game</a>, step 2). Unzip it into the <code>StoryMods</code> folder in the game folder, so that <code>StoryMods/&lt;your mod&gt;/mod.json</code> exists. Start a new campaign; <a href="#/test">Test in game</a> lists where to find each part of your mod.</p></section>
  </div>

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
  .how { counter-reset: h; }
  .how section { counter-increment: h; }
  .qa.how section::before { content: "How to " counter(h); }
  .qa section::before { content: "Question " counter(q); position: absolute; left: 1.15rem; top: .55rem; font: 700 .7rem/1 var(--caps); letter-spacing: .16em; text-transform: uppercase; color: var(--form); }
  .qa h3 { margin: 0 0 .35rem; font-size: 1.08rem; }
  .qa p { margin: 0; color: var(--text-2); font-size: .98rem; }
  @media (max-width: 760px) { .qa { grid-template-columns: 1fr; } }
  @media (max-width: 640px) { dl { grid-template-columns: 1fr; } dt { border-right: none; border-bottom: none; padding-bottom: 0; } }
</style>
