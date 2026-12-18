<script lang="ts">
  import OpenMod from '../components/OpenMod.svelte';
  import { app, saveSetup, setIndex, setDx, dx, setWar, war, setRx, rx } from '../lib/state.svelte.ts';
  import { isRecordsIndex } from '../lib/records.ts';
  import { WAR_INDEX_FILE } from '../lib/warindex.ts';
  import { isDialogueIndex } from '../lib/dialogue.ts';
  import { PANEL_TEXTS_FORMAT, sameGame, stampFormat, storyName } from '../lib/gameindex.ts';
  import { oldKit } from '../lib/kitversion.ts';
  import Copy from '../components/Copy.svelte';

  /** The Suzerain Story Kit release zip (KitLoader, ModKit Runtime, an empty StoryMods folder): scripts/copy-runtime.mjs. */
  const STORY_KIT = 'downloads/Suzerain-Story-Kit.zip';
  const os = $derived(app.setup.os);
  const win = $derived(os === 'windows');
  const gameDir = $derived(win ? 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Suzerain' : '~/.local/share/Steam/steamapps/common/Suzerain');
  const sep = $derived(win ? '\\' : '/');
  /** A path inside the game folder, as this computer writes it. */
  const inGame = (...p: string[]) => [gameDir, ...p].join(sep);
  const KIT = __KIT_VERSION__;
  /** The game's Story Kit when it is older than this editor's (from the connected game index). */
  const behind = $derived(oldKit(app.index?.stamp));
  const LAUNCH = 'WINEDLLOVERRIDES="version=n,b" %command%';
  function setOs(v: 'windows' | 'linux' | 'mac') { app.setup.os = v; saveSetup(); }
  // a connected game index shows the kit is installed and the game was started with it
  const steps = $derived([app.setup.kit || !!app.index, app.setup.started || !!app.index, !!app.index]);
  const done = $derived(steps.filter(Boolean).length);
  const current = $derived(steps.findIndex(s => !s));

  function tick(k: 'kit' | 'started', v: boolean) { app.setup[k] = v; saveSetup(); }
  let err = $state('');
  let loading = $state('');
  /** Reads the dialogue indexes among some files (one per story); the game index first when it is there. */
  async function readFiles(files: { name: string; file: () => Promise<File> }[]) {
    const ixFile = files.find(f => f.name === 'game-index.json');
    const dxs = files.filter(f => isDialogueIndex(f.name));
    const warFile = files.find(f => f.name === WAR_INDEX_FILE);
    const rxs = files.filter(f => isRecordsIndex(f.name));
    if (!ixFile && !dxs.length && !warFile && !rxs.length) throw new Error('Pick game-index.json, and the dialogue-index-….json and war-index.json files next to it, from the StoryMods folder.');
    if (ixFile) { setIndex(JSON.parse(await (await ixFile.file()).text())); tick('started', true); }
    for (const f of dxs) { loading = `Reading ${f.name}…`; setDx(JSON.parse(await (await f.file()).text())); }
    if (warFile) { loading = 'Reading the war index…'; setWar(JSON.parse(await (await warFile.file()).text())); }
    for (const f of rxs) { loading = `Reading ${f.name}…`; setRx(JSON.parse(await (await f.file()).text())); }
    loading = '';
  }
  async function pickFile(e: Event) {
    const input = e.target as HTMLInputElement, list = [...(input.files ?? [])];
    input.value = ''; // so the same file can be chosen again, e.g. after the game was updated
    if (!list.length) return;
    try { await readFiles(list.map(f => ({ name: f.name, file: async () => f }))); err = ''; }
    catch (x: any) { loading = ''; err = x instanceof SyntaxError ? 'That file couldn’t be read. Pick game-index.json from the StoryMods folder.' : x.message; }
  }
</script>

<div class="page">
  <h1>Set up</h1>
  <p class="lead">Install the Suzerain Story Kit in the game folder, start the game once, then connect this editor. About ten minutes, once. After that you only need this website.</p>

  {#if behind && os !== 'mac'}
    <div class="callout warn update" id="update" role="status">
      <p><b>Your game has Story Kit {behind}. Story Kit {KIT} is out.</b> Update it so your game plays everything this editor makes.</p>
      <ol class="do">
        <li><b>Close the game</b> if it is running.</li>
        <li><a class="btn primary small" href={STORY_KIT} download>Download Suzerain-Story-Kit.zip</a></li>
        {#if win}
          <li><b>Extract it into the game folder</b>, as when you installed it: right-click the zip → <b>Extract All…</b> → <b>Browse…</b> → paste the game folder’s path → <b>Select Folder</b> → <b>Extract</b>. When Windows asks, choose <b>Replace the files in the destination</b>.
            <Copy text={gameDir} /></li>
        {:else}
          <li><b>Extract it into the game folder</b>, replacing the old files. In a terminal:
            <Copy text={`unzip -o ~/Downloads/Suzerain-Story-Kit.zip -d ${gameDir}`} /></li>
        {/if}
        <li><b>Start the game once</b>: the main menu says <b>Suzerain Story Kit {KIT}</b>. Then <b>pick the files again</b> in step 3 below, so the editor gets what the new kit writes.</li>
      </ol>
      <p class="hint">Your story mods, your saves{#if !win}, the launch option{/if} and your work in this editor stay as they are. <a href="https://github.com/wleeaf/suzerain-story-kit/releases/tag/v{KIT}" target="_blank" rel="noopener">What’s new in {KIT}</a></p>
    </div>
  {/if}

  <div class="os" role="group" aria-labelledby="os-label">
    <span id="os-label">My computer runs</span>
    <div class="seg">
      <button class:sel={os === 'windows'} aria-pressed={os === 'windows'} onclick={() => setOs('windows')}>Windows</button>
      <button class:sel={os === 'linux'} aria-pressed={os === 'linux'} onclick={() => setOs('linux')}>Linux or Steam Deck</button>
      <button class:sel={os === 'mac'} aria-pressed={os === 'mac'} onclick={() => setOs('mac')}>macOS</button>
    </div>
  </div>

  {#if os === 'mac'}
    <div class="callout warn">
      <p><b>macOS isn’t supported.</b> The Story Kit’s loader, KitLoader, is a Windows program that the game loads as <code>version.dll</code>. It works on Windows 10 and 11, and on Linux and Steam Deck through Proton, but the Mac version of Suzerain can’t load it.</p>
      <p>To write and test story mods you need Suzerain on Steam on a Windows or Linux computer, or on a Steam Deck. Pick it above to see its steps.</p>
    </div>
  {:else}

  <ol class="progress" aria-label="Progress">
    {#each ['Install the Story Kit', 'Start the game once', 'Connect this editor'] as label, k}
      <li class:done={steps[k]} class:now={current === k}><span class="dot" aria-hidden="true">{steps[k] ? '✓' : k + 1}</span>{label}<span class="vh">{steps[k] ? ' (done)' : current === k ? ' (next)' : ''}</span></li>
    {/each}
  </ol>

  <section class="step" class:done={steps[0]} id="install">
    <h2><span class="num">1</span>Install the Suzerain Story Kit</h2>
    <p>The Story Kit lets Suzerain load story mods. It is one zip with <b>KitLoader</b>, a small mod loader, and the <b>ModKit Runtime</b>, which adds story mods to the game. It brings everything it needs and never goes online. You need Suzerain 4.0 on Steam.</p>
    <ol class="do">
      <li><b>Close the game</b> if it is running.</li>
      <li><b>Remove MelonLoader or Zille War 3.1 first</b>, if you have either installed. If you never installed them, skip this.
        <details class="more"><summary>What to delete</summary>
          <p>If the game folder has <code>{win ? 'Uninstall The Zille War.bat' : 'uninstall-the-zille-war.sh'}</code>, run it (when it says you can delete the “moddingkit” save folder: don’t). Otherwise delete these from the game folder, those that exist:</p>
          <ul>
            <li><code>version.dll</code>, <code>dobby.dll</code></li>
            <li>the folders <code>MelonLoader</code>, <code>Mods</code>, <code>Plugins</code>, <code>UserData</code>, <code>UserLibs</code></li>
            <li><code>{['LICENSES', 'MelonLoader-LICENSE.md'].join(sep)}</code>, <code>{['LICENSES', 'SuzerainModdingKit-LICENSE.txt'].join(sep)}</code></li>
            <li><code>README - The Zille War.txt</code></li>
          </ul>
          <p>Saves from Zille War 3.1 carry over to the new Zille War.</p>
        </details></li>
      <li><b>Download the Story Kit:</b> <a class="btn primary small" href={STORY_KIT} download>Download Suzerain-Story-Kit.zip</a>
        <span class="hint">The same zip players install from Nexus Mods (“Suzerain Story Kit”).</span></li>
      <li><b>Open the game folder.</b> In Steam, open your <b>Library</b>, right-click <b>Suzerain</b>, then choose <b>Manage</b> → <b>Browse local files</b>. A folder opens; it holds <code>Suzerain.exe</code>. It is usually:
        <Copy text={gameDir} />
        {#if !win}<span class="hint">On a Steam Deck it is <code>/home/deck/.local/share/Steam/steamapps/common/Suzerain</code>. With Steam from Flathub: <code>~/.var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps/common/Suzerain</code>. A game on another drive is in that drive’s Steam library, under <code>steamapps/common/Suzerain</code>.</span>
        {:else}<span class="hint">A game on another drive is in that drive’s Steam library, under <code>steamapps\common\Suzerain</code>.</span>{/if}</li>
      {#if win}
        <li><b>Extract the zip into that folder.</b> Right-click <code>Suzerain-Story-Kit.zip</code> in your Downloads folder → <b>Extract All…</b> → <b>Browse…</b> → choose the game folder from the step above → <b>Select Folder</b> → <b>Extract</b>. If Windows asks whether to replace files, choose <b>Replace</b>.</li>
      {:else}
        <li><b>Extract the zip into that folder.</b> {#if os === 'linux'}On a Steam Deck, switch to <b>Desktop Mode</b> first (Steam button → Power → Switch to Desktop).{' '}{/if}Open the zip with your file manager and extract everything into the game folder, or in a terminal:
          <Copy text={`unzip -o ~/Downloads/Suzerain-Story-Kit.zip -d ${gameDir}`} /></li>
      {/if}
      <li><b>Check the result.</b> <code>version.dll</code> must sit right next to <code>Suzerain.exe</code>, with the folders <code>KitLoader</code> and <code>StoryMods</code> beside it:
        <pre class="tree">Suzerain{sep}
├─ Suzerain.exe
├─ <b>version.dll</b>
├─ <b>KitLoader{sep}</b>      (the runtime is KitLoader{sep}Mods{sep}ModKit.Runtime.dll)
├─ <b>StoryMods{sep}</b>
└─ README - Suzerain Story Kit.txt</pre>
        <span class="hint">If you see a folder <code>Suzerain-Story-Kit</code> with these inside it instead, move its contents up into the game folder.</span></li>
      {#if !win}
        <li><b>Tell Proton to load it.</b> In Steam, right-click <b>Suzerain</b> → <b>Properties…</b> → <b>General</b>. Paste this into the <b>Launch Options</b> box at the bottom, then close the window (it saves by itself):
          <Copy text={LAUNCH} />
          <span class="hint">Without it, Proton ignores <code>version.dll</code> and the game starts without mods. If the box already has something with <code>%command%</code>, put <code>WINEDLLOVERRIDES="version=n,b"</code> in front of it.</span></li>
      {/if}
    </ol>
    <label class="check"><input type="checkbox" checked={steps[0]} onchange={e => tick('kit', (e.target as HTMLInputElement).checked)} /> I’ve done this</label>
  </section>

  <section class="step" class:done={steps[1]} id="start">
    <h2><span class="num">2</span>Start the game once</h2>
    <ol class="do">
      <li><b>Start Suzerain from Steam</b> as usual{#if !win}{' '}(on a Steam Deck, Game Mode is fine){/if}.</li>
      <li><b>Wait for the main menu.</b> The first start takes longer, about one to two minutes, while KitLoader prepares itself from your copy of the game. No window shows this. It happens once, and once more after each game update.</li>
      <li><b>Check the main menu.</b> In the top-left corner of the screen, a small label says <b>Suzerain Story Kit {KIT}</b>, followed by your story mods. Then you can quit.</li>
    </ol>
    <p>While the game starts, the runtime writes <code>game-index.json</code> and one <code>dialogue-index-….json</code> per story into the <code>StoryMods</code> folder. They describe <i>your</i> copy of the game (characters, places, turns, values and its own texts), so this editor can offer them in its lists. They stay on your computer.</p>
    <details class="more"><summary>No “Suzerain Story Kit” line on the main menu?</summary>
      <ul>
        <li>Open <code>KitLoader.log</code> in the game folder: it says what went wrong. <code>KitLoader.prev.log</code> is the start before.</li>
        <li><b>No <code>KitLoader.log</code> at all:</b> <code>version.dll</code> isn’t next to <code>Suzerain.exe</code>, an antivirus removed it{#if !win}, or the launch option from step 1 is missing{/if}.</li>
        <li>KitLoader runs only with Suzerain 4.0. After a game update, the first start is slow again.</li>
      </ul>
    </details>
    <label class="check"><input type="checkbox" checked={steps[1]} onchange={e => tick('started', (e.target as HTMLInputElement).checked)} /> I’ve done this, and the menu shows “Suzerain Story Kit”</label>
  </section>

  <section class="step" class:done={steps[2]} id="connect">
    <h2><span class="num">3</span>Connect this editor to your game</h2>
    {#if app.index}
      <div class="callout good"><b>Connected:</b> Suzerain {app.index.gameVersion}, {(app.index.entities.CharacterData ?? []).length} characters,
        {(app.index.entities.MapTokenData ?? []).length} map places, {app.index.variables.length.toLocaleString('en')} game values.</div>
      {#if dx.packs.length}
        <div class="callout good"><b>Dialogue index connected</b> for {dx.packs.map(p => `${app.index?.storypacks.find(s => s.NameInDatabase === p.pack)?.DisplayName ?? p.pack} (${p.conversations} conversations)`).join(', ')}.
          {#if dx.packs.some(p => !sameGame(p.stamp, app.index?.stamp))}<br /><b>Some of it is from another version of the game.</b> Pick the files again.{/if}</div>
        {@const older = dx.packs.filter(p => stampFormat(p.stamp) < PANEL_TEXTS_FORMAT)}
        {#if older.length}
          <div class="callout warn"><b>The dialogue index of {older.map(p => storyName(app.index, p.pack)).join(' and ')} was written by Story Kit 0.1.0.</b>
            It has the conversations, news, reports and decrees, but not the texts of the game’s panels, map and top bar. Those appear once you start the game with Story Kit 0.3.0 and pick the files here again.</div>
        {/if}
      {:else}
        <div class="callout warn"><b>The dialogue index isn’t connected yet.</b> You need it only to change the game’s own conversations, texts and decrees. Pick the files again, with the <code>dialogue-index-….json</code> files.</div>
      {/if}
      {#if rx.packs.length}
        <div class="callout good"><b>Records index connected</b> for {rx.packs.map(p => `${storyName(app.index, p.pack)} (${p.records.toLocaleString('en')} records)`).join(', ')}.
          {#if rx.packs.some(p => !sameGame(p.stamp, app.index?.stamp))}<br /><b>Some of it is from another version of the game.</b> Pick the files again.{/if}</div>
      {:else}
        <div class="callout warn"><b>The records index isn’t connected yet.</b> You need it only for <b>Game records</b>: changing, removing or copying any record of the game. It is written by Story Kit 0.3.0 and later: start the game once with it, then pick the files again, with the <code>records-….json</code> files.</div>
      {/if}
      {#if war.tiles}
        <div class="callout good"><b>War index connected:</b> the Pales war map with {war.tiles} tiles and {war.units} unit types{war.source === 'game' ? ', as your last war set it up' : ', made from the game files'}.</div>
      {/if}
      <p>After a game update, start the game once more and pick the files here again.</p>
    {:else}
      <p>Give the editor the files the game wrote in step 2. They are in the <code>StoryMods</code> folder in the game folder:</p>
      <Copy text={inGame('StoryMods')} />
    {/if}
    <div class="row">
      <label class="btn" class:primary={!app.index}>{app.index ? 'Pick the files again…' : 'Pick the files…'}<input type="file" multiple accept=".json,application/json" class="vh" onchange={pickFile} /></label>
    </div>
    {#if loading}<p class="hint" role="status">{loading}</p>{/if}
    {#if err}<div class="callout bad" role="alert">{err}</div>{/if}
    <table class="files">
      <thead><tr><th>File in StoryMods</th><th>What it is for</th></tr></thead>
      <tbody>
        <tr><td><code>game-index.json</code></td><td><b>Needed.</b> The characters, places, turns and values of your game.</td></tr>
        <tr><td><code>dialogue-index-StoryPack_Rizia.json</code>, <code>dialogue-index-StoryPack_Main.json</code> (Sordland), …</td><td>One per story. Needed to change the game’s own conversations, texts and decrees.</td></tr>
        <tr><td><code>records-StoryPack_Rizia.json</code>, <code>records-StoryPack_Main.json</code>, …</td><td>One per story. Every record of the game, for <b>Game records</b> (Story Kit 0.3.0 and later).</td></tr>
        <tr><td><code>war-index.json</code></td><td>Only for wars in Rizia: the tiles and units of the Pales war map. The runtime writes it with the game index when the game first starts with the kit, from the game’s own files.</td></tr>
      </tbody>
    </table>
    <p class="hint">In the file window, open the <code>StoryMods</code> folder, select all its files (<kbd>Ctrl</kbd>+<kbd>A</kbd>) and click Open; other files are ignored. The editor only reads a copy of them, which works in every browser wherever the game is installed. Your mod never contains these files or the game’s text.</p>
    {#if !win}<p class="hint">Can’t see the <code>.local</code> folder in the file window? Press <kbd>Ctrl</kbd>+<kbd>H</kbd> to show hidden folders, or <kbd>Ctrl</kbd>+<kbd>L</kbd> and paste the path.</p>
    {:else}<p class="hint">In the file window, you can paste the folder’s path into the address bar at the top.</p>{/if}
  </section>

  {#if app.index}
    <div class="next">
      <h2>You’re ready</h2>
      <p>Start with the lessons. The first two take about ten minutes and end with a conversation you can play.</p>
      <div class="row"><a class="btn primary" href="#/learn/basics">Start the first lesson</a><a class="btn" href="#/write">Go straight to writing</a></div>
    </div>
  {/if}

  <section class="reopen">
    <h2>Coming back to a mod you made?</h2>
    <OpenMod />
  </section>

  <h2 class="ref" id="reference">Good to know</h2>

  <h3>Where mods go, and how to install one</h3>
  <p>Each story mod is a folder in <code>StoryMods</code> with a <code>mod.json</code> directly inside it:</p>
  <Copy text={inGame('StoryMods', 'the-mod', 'mod.json')} />
  <ul class="plain">
    <li><b>A mod zip with a <code>StoryMods</code> folder inside</b> (like The Zille War from Nexus Mods): extract it into the game folder.</li>
    <li><b>A mod zip with just the mod’s folder</b> (as this editor downloads them): extract it into the <code>StoryMods</code> folder.</li>
    <li>Then start the game. The main menu line lists the story mods that loaded.</li>
    <li>To update a mod, delete its old folder first, then extract the new one.</li>
  </ul>

  <h3>Turn mods off without uninstalling</h3>
  <ul class="plain">
    <li><b>One mod:</b> move its folder out of <code>StoryMods</code> (for example to your Desktop). Move it back to turn it on.</li>
    <li><b>All mods:</b> create an empty file named <code>disabled</code> (no extension) in the <code>KitLoader</code> folder, or add <code>--kitloader-off</code> to the game’s launch options{#if !win}{' '}(after <code>%command%</code>){/if}. Delete the file or remove the option to turn them back on.</li>
    <li>A campaign played with a story mod should be continued with it.</li>
  </ul>

  <h3>The load report and the logs</h3>
  <table class="files">
    <tbody>
      <tr><td><code>{inGame('StoryMods', 'load-report.json')}</code></td><td>Written at every start: what each story mod loaded, and what was skipped and why. <a href="#/test">Test in game</a>, step 4, explains it.</td></tr>
      <tr><td><code>{inGame('KitLoader.log')}</code></td><td>KitLoader’s log of the last start. It should contain “Mods are running.” and “Load report written”. <code>KitLoader.prev.log</code> is the start before.</td></tr>
      <tr><td>{#if win}<code>%USERPROFILE%\AppData\LocalLow\Torpor Games\Suzerain</code>{:else}<code>&lt;Steam library&gt;/steamapps/compatdata/1207650/pfx/drive_c/users/steamuser/AppData/LocalLow/Torpor Games/Suzerain</code>{/if}</td><td>Your saves. Installing or uninstalling never touches them; back them up before modding, as with any mod.</td></tr>
    </tbody>
  </table>
  <p class="hint">Please report problems with <code>KitLoader.log</code> and <code>load-report.json</code>.</p>

  <h3>Uninstall</h3>
  <p>Close the game, then delete these from the game folder:</p>
  <ul class="plain">
    <li><code>version.dll</code></li>
    <li>the <code>KitLoader</code> folder</li>
    <li>the <code>StoryMods</code> folder (your story mods are in it)</li>
    <li><code>KitLoader.log</code> and <code>KitLoader.prev.log</code></li>
    <li><code>README - Suzerain Story Kit.txt</code> and the story mods’ README files</li>
  </ul>
  {#if !win}<p>Then clear the launch option in Steam, unless another mod needs it.</p>{/if}
  <p>Saves are kept.</p>
  {/if}
</div>

<style>
  .os { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem 1rem; margin: 1.6rem 0 1.2rem; }
  .os > span { font-weight: 650; }
  .seg { display: inline-flex; border: 1px solid var(--field-line); border-radius: var(--radius); overflow: hidden; }
  .seg button { border: none; border-radius: 0; min-height: 2.3rem; font-weight: 600; }
  .seg button + button { border-left: 1px solid var(--field-line); }
  .seg .sel, .seg .sel:hover:not(:disabled) { background: var(--accent); color: var(--on-fill); }

  .progress { list-style: none; display: flex; flex-wrap: wrap; gap: .4rem 1.4rem; margin: 0 0 1.4rem; padding: .7rem 1rem; background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; }
  .progress li { display: flex; align-items: center; gap: .5rem; font-weight: 600; color: var(--muted); }
  .progress .dot { display: grid; place-items: center; width: 1.6rem; height: 1.6rem; border-radius: 50%; border: 1.5px solid currentColor; font-size: .85rem; }
  .progress .now { color: var(--accent-2); }
  .progress .now .dot { background: var(--accent); border-color: var(--accent); color: var(--on-fill); }
  .progress .done { color: var(--good); }
  .progress .done .dot { background: var(--good); border-color: var(--good); color: var(--on-fill); }

  .step { padding: 1.4rem 0 1.6rem; border-top: 1px solid var(--line); }
  .step h2 { display: flex; align-items: center; gap: .7rem; margin: 0 0 .6rem; font-size: 1.35rem; }
  .num { display: grid; place-items: center; flex: none; width: 2rem; height: 2rem; border-radius: 50%; background: var(--accent); color: var(--on-fill); font-size: 1rem; }
  .done .num { background: var(--good); }
  .do { margin: .8rem 0 1rem; padding-left: 1.4rem; }
  .do > li { margin: .7rem 0; padding-left: .3rem; }
  .do > li::marker { font-weight: 700; color: var(--accent-2); }
  .do .hint { margin-top: .2rem; }
  .more { margin: .5rem 0 .2rem; }
  .more summary { display: inline-flex; align-items: center; font-weight: 600; color: var(--accent); padding: .15rem 0; }
  .more[open] { padding: .3rem .9rem .5rem; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface-2); }
  .more ul { margin: .3rem 0; padding-left: 1.2rem; }
  .tree { font-family: var(--mono); font-size: .88rem; background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--radius); padding: .7rem 1rem; line-height: 1.55; overflow-x: auto; margin: .5rem 0 .3rem; }
  .tree b { color: var(--accent-2); }
  .check { display: inline-flex; gap: .6rem; align-items: center; font-weight: 600; cursor: pointer; padding: .55rem .9rem; border: 1px solid var(--field-line); border-radius: var(--radius); background: var(--surface); }
  .check:hover { border-color: var(--accent); }
  .check:has(input:checked) { border-color: var(--good); background: var(--good-soft); }
  .row { margin: 1rem 0 .6rem; }
  .files { margin: 1rem 0 .6rem; }
  .files td:first-child { width: 42%; }
  .files code { font-size: .82rem; }
  .next { margin: 1.6rem 0 0; padding: 1.1rem 1.3rem; border: 1px solid var(--good-line); border-left: 4px solid var(--good); border-radius: 8px; background: var(--good-soft); }
  .next h2 { margin: 0 0 .3rem; }
  .ref { margin-top: 3rem; padding-top: 1.4rem; border-top: 1px solid var(--line); }
  .plain { padding-left: 1.2rem; }
  .plain li { margin: .35rem 0; }
  @media (max-width: 640px) { .files td:first-child { width: auto; } }
  .update ol.do { margin: .4rem 0; }
  .update p { margin: .3rem 0; }
</style>
