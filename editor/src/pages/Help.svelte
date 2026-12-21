<script lang="ts">
  // Help: how to do the common things, the words, questions. #/help/<topic> opens it at a topic (the search in the top
  // bar lists them: lib/search.ts HELP_TOPICS).
  import OpenMod from '../components/OpenMod.svelte';
  import Copy from '../components/Copy.svelte';
  import OsTag from '../components/OsTag.svelte';
  import { route } from '../lib/router.svelte.ts';
  import { WIZARDS } from '../lib/wizards/index.ts';
  import { openWizard } from '../lib/workbench.svelte.ts';
  const topic = $derived(route.path.split('/').filter(Boolean)[1] ?? '');
  $effect(() => {
    if (!topic) return;
    const el = document.getElementById(`help-${topic}`);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1600);
  });
</script>


<div class="page">
  <h1>Help</h1>
  <p class="lead">How to do the common things, the words used in the editor, and answers to common questions.</p>

  <h2>How do I…</h2>
  <div class="qa how">
    <section id="help-get-step-by-step-help-with-a-task"><h3>Get step-by-step help with a task?</h3>
      <p>Click <b>Start</b> in the left sidebar. Each task there asks a few plain questions, one step at a time, then makes what you asked for and opens it in the editor, where you can change everything it made. The last step, <b>Check and add</b>, lists what will be added; <b>Undo</b> takes a whole task back in one go. On the start screen, press a task’s number or letter to start it; the search in the top bar finds them too. The editor needs your game connected (<a href="#/setup">Set up</a>) to offer the story’s people, places and turns.</p>
      <ul class="wiz">
        {#each WIZARDS as w}<li><button class="link" onclick={() => openWizard(w.id)}>{w.what}</button><span>{w.how}</span></li>{/each}
      </ul>
      <p><a href="#/learn/wizards">Lesson</a></p></section>
    <section id="help-make-something-happen-on-a-certain-turn"><h3>Make something happen on a certain turn?</h3>
      <p>In a rule (“Only available if”, “Publish when”, …), click <b>+ Add a test</b>, pick <b>Turn number</b> and choose <b>is</b> or <b>is at least</b> and the turn. To place a conversation or a decision in a turn, use <b>When and where</b>: type “turn 3” to see that turn’s events.</p></section>
    <section id="help-react-to-a-decree-the-player-signed"><h3>React to a decree the player signed?</h3>
      <p>In a rule, click <b>+ Add a test</b> and type the decree’s name, then pick <b>Decree signed: …</b>. The editor adds a yes/no memory item and a small game decree edit that sets it when the player signs the decree.</p></section>
    <section id="help-read-or-change-authority-budget-or-energ"><h3>Read or change Authority, Budget or Energy?</h3>
      <p>Pick them by name in any rule or change; the story’s key numbers come first in the list. A change of 1 to 3 is what the game’s own choices usually give or take.</p></section>
    <section id="help-change-a-line-of-one-of-the-games-conver"><h3>Change a line of one of the game’s conversations?</h3>
      <p>In the left menu, under <b>Make something</b>, open <b>Game edits</b> and click <b>Game conversation edit</b>, or start it from the start screen. Pick the conversation, or find it by typing a few words of the line under <b>Or find a line</b>. Click the line, then <b>Change the words</b>, and write the new words in the line itself. <a href="#/learn/convedit">Lesson</a></p></section>
    <section id="help-add-an-answer-to-one-of-the-games-menus"><h3>Add an answer to one of the game’s menus?</h3>
      <p>In a game conversation edit, click one of the menu’s options (a row that says <b>You</b>), then <b>Add an option beside this one</b>, right under it (or click the line just before the menu, then <b>Add an option to the menu below</b>). Write its button text; what follows it goes in the script, under the edit. <a href="#/learn/convedit">Lesson</a></p></section>
    <section id="help-find-a-character-place-or-game-value"><h3>Find a character, place or game value?</h3>
      <p>Every box that asks for one is a list: click it and type part of a name. You never need to type the game’s internal names; the list shows them in small print if you want them.</p></section>
    <section id="help-use-my-own-music-or-sounds"><h3>Use my own music or sounds?</h3>
      <p>Upload Ogg Vorbis (.ogg) or WAV files under <a href="#/write/audio">Music and sounds</a>. They are then listed first wherever you pick music or a sound: “Play music” and “Play sound” in a change, a conversation’s music, a war’s map music. Music plays once, then loops; for a separate loop, upload a second file named like the first with <code>_Loop</code> at the end. MP3 doesn’t work in the game: save it as Ogg.</p></section>
    <section id="help-put-my-mod-in-the-game-and-test-it"><h3>Put my mod in the game and test it?</h3>
      <ol>
        <li>Download the zip: <b>Download</b> in the top bar, or <a href="#/test">Test in game</a>, step 2.</li>
        <li>Extract it into the <code>StoryMods</code> folder in the game folder, so that this file exists:
          <Copy text={'StoryMods/<your mod>/mod.json'} kind="path" /></li>
        <li>Start a new campaign. <a href="#/test">Test in game</a> lists where to find each part of your mod.</li>
      </ol></section>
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
    <dt>Runtime</dt><dd>The part of the Story Kit that loads story mods into the game: <code>ModKit.Runtime.dll</code>, in the <code>KitLoader</code> folder.</dd>
    <dt>Story Kit</dt><dd>The Suzerain Story Kit: what players install once to play story mods. It holds <b>KitLoader</b>, the mod loader that lets the game load the runtime, and the runtime itself.</dd>
    <dt>Load report</dt><dd>The file <code>load-report.json</code> in <code>StoryMods</code>. The game writes it at every start; it says what loaded.</dd>
  </dl>

  <h2>Questions</h2>
  <div class="qa">
    <section id="help-where-is-the-game-folder"><h3>Where is the game folder?</h3>
      <p>In Steam, right-click <b>Suzerain</b> → <b>Manage</b> → <b>Browse local files</b>. It is usually:</p>
      <p><OsTag os="windows" /></p>
      <Copy text={'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Suzerain'} kind="path" />
      <p><OsTag os="linux" text="Linux and Steam Deck" /></p>
      <Copy text="~/.local/share/Steam/steamapps/common/Suzerain" kind="path" />
      <p><a href="#/setup">Set up</a> lists other places, such as another drive or Flathub Steam.</p></section>
    <section id="help-does-it-work-on-a-mac"><h3>Does it work on a Mac?</h3>
      <p>No. The Story Kit’s loader is a Windows program. It runs on <OsTag os="windows" text="Windows 10 and 11" />, and through Proton on <OsTag os="linux" /> and <OsTag os="deck" />.</p></section>
    <section id="help-how-do-i-turn-mods-off"><h3>How do I turn mods off?</h3>
      <ul>
        <li><b>One mod:</b> move its folder out of <code>StoryMods</code>.</li>
        <li><b>All of them:</b> create an empty file named <code>disabled</code> in the <code>KitLoader</code> folder.</li>
      </ul>
      <p><a href="#/setup">Set up</a> also says how to uninstall.</p></section>
    <section id="help-where-is-my-work-saved"><h3>Where is my work saved?</h3>
      <p>In this browser, automatically. Clearing your browser data deletes it, so download your mod now and then (Test in game, step 2): the zip is your backup, pictures, music and sounds included.</p>
      <OpenMod /></section>
    <section id="help-can-i-work-on-two-mods"><h3>Can I work on two mods?</h3>
      <p>One at a time. Download the current one, then click your mod’s name in the top bar and <b>Start a new mod</b>. Open the old one again from its zip or its folder in <code>StoryMods</code>.</p></section>
    <section id="help-the-game-updated-and-my-lists-look-wrong"><h3>The game updated and my lists look wrong.</h3>
      <p>Start the game once so it writes a fresh <code>game-index.json</code>, then connect again in Set up, step 3.</p></section>
    <section id="help-my-conversation-doesnt-appear"><h3>My conversation doesn’t appear.</h3>
      <p>Follow step 4 on <a href="#/test">Test in game</a>. The usual causes are a doubled folder, an old save, or a rule that was false.</p></section>
    <section id="help-can-i-break-my-saves"><h3>Can I break my saves?</h3>
      <p>A campaign saved with your mod may refer to your conversations and memory. If you remove the mod, that campaign continues without them. Keep the mod installed for campaigns you started with it.</p></section>
    <section id="help-is-this-made-by-torpor-games"><h3>Is this made by Torpor Games?</h3>
      <p>No. Suzerain is made by Torpor Games. This is an unofficial fan tool, not endorsed by them. It includes no game files: everything it knows about the game comes from your own copy.</p></section>
  </div>
</div>
<style>
  dl { display: grid; grid-template-columns: 11rem 1fr; margin: .8rem 0 0; border-top: 1px solid var(--line); }
  dt, dd { padding: .5rem .2rem; border-bottom: 1px solid var(--line-2); }
  dt { font-weight: 500; }
  dd { margin: 0; color: var(--text-2); }
  .qa { margin-top: .6rem; border-top: 1px solid var(--line); }
  .qa section { padding: .75rem .2rem .8rem; border-bottom: 1px solid var(--line-2); scroll-margin-top: calc(var(--topbar) + 1rem); }
  .qa section:global(.flash) { background: var(--accent-soft); }
  .qa h3 { margin: 0 0 .25rem; font-size: 1.04rem; }
  .qa p { margin: 0; color: var(--text-2); }
  .wiz { list-style: none; margin: .5rem 0; padding: 0; }
  .wiz li { display: grid; grid-template-columns: minmax(12rem, 22rem) 1fr; gap: .2rem 1rem; padding: .3rem 0; border-bottom: 1px solid var(--line-2); }
  .wiz span { color: var(--muted); }
  .wiz .link { all: unset; cursor: pointer; color: var(--link); text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); }
  .wiz .link:hover { text-decoration-color: currentColor; }
  .wiz .link:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  @media (max-width: 640px) { .wiz li { grid-template-columns: 1fr; } }
  @media (max-width: 640px) { dl { grid-template-columns: 1fr; } dt { border-bottom: none; padding-bottom: 0; } }
</style>
