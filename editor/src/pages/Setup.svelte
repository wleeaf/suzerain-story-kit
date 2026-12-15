<script lang="ts">
  import { app, saveSetup, setIndex, saveHandle, setDx, dx, setWar, war } from '../lib/state.svelte.ts';
  import { WAR_INDEX_FILE } from '../lib/warindex.ts';
  import { isDialogueIndex } from '../lib/dialogue.ts';
  import { sameGame } from '../lib/gameindex.ts';
  import DocHead from '../components/DocHead.svelte';
  import Stamp from '../components/Stamp.svelte';

  /** The Suzerain Story Kit release zip (KitLoader, ModKit Runtime, an empty StoryMods folder): scripts/copy-runtime.mjs. */
  const STORY_KIT = 'downloads/Suzerain-Story-Kit.zip';
  const os = $derived(app.setup.os);
  const gameDir = $derived(os === 'windows' ? 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Suzerain' : '~/.local/share/Steam/steamapps/common/Suzerain');
  const sep = $derived(os === 'windows' ? '\\' : '/');
  const steps = $derived([app.setup.kit, app.setup.started, !!app.index]);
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
    if (!ixFile && !dxs.length && !warFile) throw new Error('Pick game-index.json, and the dialogue-index-….json and war-index.json files next to it, from the StoryMods folder.');
    if (ixFile) { setIndex(JSON.parse(await (await ixFile.file()).text())); tick('started', true); }
    for (const f of dxs) { loading = `Reading ${f.name}…`; setDx(JSON.parse(await (await f.file()).text())); }
    if (warFile) { loading = 'Reading the war index…'; setWar(JSON.parse(await (await warFile.file()).text())); }
    loading = '';
  }
  async function pickFile(e: Event) {
    const input = e.target as HTMLInputElement, list = [...(input.files ?? [])];
    input.value = ''; // so the same file can be chosen again, e.g. after the game was updated
    if (!list.length) return;
    try { await readFiles(list.map(f => ({ name: f.name, file: async () => f }))); err = ''; }
    catch (x: any) { loading = ''; err = x instanceof SyntaxError ? 'That file couldn’t be read. Pick game-index.json from the StoryMods folder.' : x.message; }
  }
  const hasFS = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  async function pickFolder() {
    try {
      const dir: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({ id: 'storymods', mode: 'readwrite' });
      await dir.getFileHandle('game-index.json');   // NotFoundError when it is the wrong folder
      const files: { name: string; file: () => Promise<File> }[] = [];
      for await (const [name, h] of (dir as any).entries()) if (h.kind === 'file' && (name === 'game-index.json' || name === WAR_INDEX_FILE || isDialogueIndex(name))) files.push({ name, file: () => h.getFile() });
      await readFiles(files);
      await saveHandle(dir);
      err = '';
    } catch (x: any) {
      loading = '';
      if (x.name === 'AbortError') return;
      err = x.name === 'NotFoundError' || x.name === 'TypeMismatchError' ? 'There is no game-index.json in that folder. Pick the StoryMods folder inside the game folder. If it isn’t there, do step 2 again.'
        : x instanceof SyntaxError ? 'That file couldn’t be read. Pick game-index.json from the StoryMods folder.' : x.message;
    }
  }
</script>

<div class="page">
  <DocHead no="1" label="Request for installation of equipment" />
  <h1>Set up</h1>
  <p class="lead">Three steps, about ten minutes, once. After that you only need this website.</p>

  <div class="status-row boxes">
    <div class="box meter">
      <span class="cap" aria-hidden="true">Section A · Progress</span>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="3" aria-valuenow={done}>
        {#each [0, 1, 2] as k}<i class:full={steps[k]}><small>{k + 1}</small></i>{/each}
      </div>
      <p class:all={done === 3}>{done === 3 ? 'All done. You’re ready to write.' : `${done} of 3 done`}</p>
    </div>
    <div class="box os">
      <span class="cap">My computer runs:</span>
      <div class="seg" role="group" aria-label="My computer runs">
        <button class:sel={os === 'windows'} aria-pressed={os === 'windows'} onclick={() => { app.setup.os = 'windows'; saveSetup(); }}><i aria-hidden="true"></i>Windows</button>
        <button class:sel={os === 'linux'} aria-pressed={os === 'linux'} onclick={() => { app.setup.os = 'linux'; saveSetup(); }}><i aria-hidden="true"></i>Linux or Steam Deck</button>
      </div>
    </div>
  </div>

  <div class="steps">

  <section class="step" class:done={steps[0]} class:now={current === 0}>
    <div class="n"><small aria-hidden="true">Part</small>1</div>
    <div class="body">
      {#if steps[0]}<span class="stamped"><Stamp text="Completed" rot={-7} /></span>{/if}
      <h2>Install the Suzerain Story Kit</h2>
      <p>The Story Kit lets the game load story mods. It is one zip with two parts: <b>KitLoader</b>, its own small mod loader, and the <b>runtime</b>, which adds story mods to the game. It brings everything it needs and never goes online.</p>
      <ol>
        <li><b>Find the game folder.</b> In Steam, right-click <b>Suzerain</b> → <b>Manage</b> → <b>Browse local files</b>. A folder opens. It is usually:
          <span class="path">{gameDir}</span></li>
        <li><b>If you have MelonLoader or Zille War 3.1 installed, remove them first.</b> <span class="hint">The Story Kit’s README lists what to delete. Saves from Zille War 3.1 carry over.</span></li>
        <li><b>Download the Story Kit:</b> <a class="btn small primary" href={STORY_KIT} download>Suzerain-Story-Kit.zip</a>
          <span class="hint">The same zip players install from Nexus Mods (“Suzerain Story Kit”).</span></li>
        <li><b>Unzip it into the game folder</b>, next to <code>Suzerain.exe</code>. You should now see a file called <code>version.dll</code> and the folders <code>KitLoader</code> and <code>StoryMods</code> there. The runtime is inside:
          <span class="path">{gameDir}{sep}KitLoader{sep}Mods{sep}ModKit.Runtime.dll</span></li>
        {#if os === 'linux'}
          <li><b>Tell Steam to use it.</b> In Steam, right-click <b>Suzerain</b> → <b>Properties</b> → <b>General</b>. Under <b>Launch options</b>, paste:
            <span class="path">WINEDLLOVERRIDES="version=n,b" %command%</span>
            Without it, Proton ignores <code>version.dll</code> and the game starts without mods.</li>
        {/if}
      </ol>
      <label class="check"><input type="checkbox" checked={app.setup.kit} onchange={e => tick('kit', (e.target as HTMLInputElement).checked)} /> I’ve done this</label>
    </div>
  </section>

  <section class="step" class:done={steps[1]} class:now={current === 1}>
    <div class="n"><small aria-hidden="true">Part</small>2</div>
    <div class="body">
      {#if steps[1]}<span class="stamped"><Stamp text="Completed" rot={-8} /></span>{/if}
      <h2>Start the game once</h2>
      <p>Start Suzerain from Steam as usual and wait for the main menu. Then you can quit.</p>
      <div class="callout warn"><b>The first start takes longer.</b> KitLoader reads your copy of the game and prepares itself, for about a minute and a half, before the menu shows. No window opens for it; it writes what it does to <code>KitLoader.log</code> in the game folder. It only happens the first time, and again after a game update.</div>
      <p>While the game starts, the runtime writes a file called <code>game-index.json</code> into the <code>StoryMods</code> folder. It lists the characters, places, turns and values of <i>your</i> copy of the game, so this editor can offer them in its lists. It stays on your computer.</p>
      <label class="check"><input type="checkbox" checked={app.setup.started} onchange={e => tick('started', (e.target as HTMLInputElement).checked)} /> I’ve done this, and game-index.json is in StoryMods</label>
    </div>
  </section>

  <section class="step" class:done={steps[2]} class:now={current === 2}>
    <div class="n"><small aria-hidden="true">Part</small>3</div>
    <div class="body">
      {#if steps[2]}<span class="stamped"><Stamp text="Received" date tone="violet" rot={-6} /></span>{/if}
      <h2>Connect this editor to your game</h2>
      {#if app.index}
        <div class="callout good"><b>Connected.</b> Suzerain {app.index.gameVersion}: {(app.index.entities.CharacterData ?? []).length} characters,
          {(app.index.entities.MapTokenData ?? []).length} map places, {app.index.variables.length.toLocaleString()} game values.</div>
        <p>If you update the game, start it once more and connect again here.</p>
        {#if dx.packs.length}
          <div class="callout good"><b>Dialogue index connected</b> for {dx.packs.map(p => `${app.index?.storypacks.find(s => s.NameInDatabase === p.pack)?.DisplayName ?? p.pack} (${p.conversations} conversations)`).join(', ')}.
            {#if dx.packs.some(p => !sameGame(p.stamp, app.index?.stamp))}<br /><b>Some of it is from another version of the game.</b> Connect the StoryMods folder again.{/if}</div>
        {:else}
          <div class="callout warn"><b>The dialogue index isn’t connected yet.</b> You need it only to change the game’s own conversations, texts and decrees. Choose the StoryMods folder again, or pick the <code>dialogue-index-….json</code> files with the game index.</div>
        {/if}
      {:else}
        <p>Give the editor the <code>game-index.json</code> file from step 2:</p>
        <span class="path">{gameDir}{sep}StoryMods{sep}game-index.json</span>
      {/if}
      <div class="row">
        {#if hasFS}<button class="primary" onclick={pickFolder}>Choose the StoryMods folder</button>{/if}
        <label class="btn" class:primary={!hasFS && !app.index}>Choose game-index.json…<input type="file" multiple accept=".json,application/json" class="vh" onchange={pickFile} /></label>
      </div>
      {#if hasFS}<p class="hint">With the folder, the editor can also save your mod straight into the game later.</p>{/if}
      {#if app.index}
        {#if war.tiles}
          <div class="callout good"><b>War index connected:</b> the Pales war map with {war.tiles} tiles and {war.units} unit types{war.source === 'offline' ? ', made from the game files' : ''}.</div>
        {:else if app.mod.pack === 'StoryPack_Rizia'}
          <p class="hint">For wars, the editor also needs <code>war-index.json</code>: the tiles and units of the Pales war map. The runtime writes it next to the game index the first time you open a war in the game. Pick it with the other files.</p>
        {/if}
      {/if}
      <p class="hint">Next to the game index, the runtime also writes one <b>dialogue index</b> per story (<code>dialogue-index-StoryPack_Rizia.json</code>, …): the game’s own conversations, news, reports and decrees, as your copy of the game has them. The editor uses them to show you what you change, and to notice when a game update changes it. Like the game index, they stay on your computer; your mod never contains the game’s text.</p>
      {#if loading}<p class="hint">{loading}</p>{/if}
      {#if os === 'linux'}<p class="hint">Can’t see the <code>.local</code> folder in the file window? Press <kbd>Ctrl</kbd>+<kbd>H</kbd> to show hidden folders, or <kbd>Ctrl</kbd>+<kbd>L</kbd> and paste the path.</p>{/if}
      {#if err}<div class="callout bad">{err}</div>{/if}
    </div>
  </section>

  </div>

  {#if app.index}
    <div class="next">
      <span class="ok"><Stamp text="Approved" tone="green" rot={-9} size={1.2} /></span>
      <h2>You’re ready</h2>
      <p>Start with the lessons. The first two take about ten minutes and end with a conversation you can play.</p>
      <div class="row"><a class="btn primary big" href="#/learn/basics">Start the first lesson</a><a class="btn big" href="#/write">Go straight to writing</a></div>
    </div>
  {/if}
</div>

<style>
  .status-row { margin: 1.8rem 0 1.2rem; grid-template-columns: 1fr auto; }
  .meter { padding: 1.6rem 1rem .7rem; }
  .progress { display: flex; gap: .4rem; }
  .progress i { position: relative; width: 2.1rem; height: 2.1rem; border: 1.5px solid var(--form); background: #ffffffa8; display: grid; place-items: center; }
  .progress i small { position: absolute; left: .18rem; top: .1rem; font: 600 .58rem/1 var(--caps); color: var(--form); }
  .progress i::after { content: "X"; font: 700 1.5rem/1 var(--type); color: var(--typed); transform: scale(0) rotate(-6deg); transition: transform .15s steps(2); margin-top: .15rem; }
  .progress i.full::after { transform: scale(1) rotate(-4deg); }
  .meter p { margin: .55rem 0 0; font: 400 .98rem/1.3 var(--type); color: var(--typed); }
  .meter p.all { font-weight: 700; color: var(--good); }
  .os { padding: 1.6rem 1rem .8rem; }
  .seg { display: flex; flex-wrap: wrap; gap: .2rem 1.2rem; }
  .seg button { border: none; background: transparent; box-shadow: none; padding: .3rem .2rem; gap: .55rem; font: 500 1rem/1.2 var(--body); letter-spacing: 0; color: var(--text); }
  .seg button:hover:not(:disabled) { background: transparent; box-shadow: none; text-decoration: underline; }
  .seg i { width: 1.2rem; height: 1.2rem; border: 1.5px solid var(--form); background: #ffffffb0; display: grid; place-items: center; font: normal 700 1.05rem/1 var(--type); color: var(--typed); }
  .seg .sel i::after { content: "X"; margin-top: .05rem; transform: rotate(-4deg); }
  .seg .sel { font-weight: 650; }

  .step { position: relative; display: grid; grid-template-columns: 4.2rem 1fr; gap: 1.4rem; padding: 1.8rem 0 1.9rem; border-top: 1px solid var(--rule); }
  .steps { border-bottom: 1px solid var(--rule); }
  .n {
    align-self: start; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 4.2rem; height: 4.6rem; border: 2px solid var(--form);
    font: 800 2.8rem/1 var(--stencil); color: var(--form-2); background: #ffffff70; transition: background-color .3s, color .3s;
  }
  .n small { font: 700 .62rem/1 var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--form); margin-bottom: .1rem; }
  .now .n { background: var(--form); color: var(--paper); border-color: var(--form-2); }
  .now .n small { color: var(--paper); }
  .now::before { content: "Do this next"; position: absolute; left: 0; top: .5rem; font: 700 .7rem/1 var(--caps); letter-spacing: .16em; text-transform: uppercase; color: var(--red); }
  .done .n { color: var(--rule); }
  .body { position: relative; min-width: 0; }
  .stamped { position: absolute; right: 0; top: -.4rem; pointer-events: none; z-index: 1; }
  .step h2 { margin: .2rem 0 .5rem; font-size: 1.85rem; padding-right: 9rem; }
  .done h2 { color: var(--form-3); }
  .done .body > p, .done ol { opacity: .8; }
  ol { padding-left: 0; list-style: none; counter-reset: li; }
  li { counter-increment: li; position: relative; margin: .75rem 0; padding-left: 2.2rem; }
  li::before { content: "(" counter(li, lower-alpha) ")"; position: absolute; left: 0; top: .02rem; font: 700 .95rem/1.6 var(--type); color: var(--form); }
  .check {
    display: inline-flex; gap: .65rem; align-items: center; font-weight: 600; margin-top: .7rem; cursor: pointer; padding: .55rem .95rem .55rem .7rem;
    border: 1px dashed var(--form); background: #ffffff70; transition: background-color .2s, border-color .2s;
  }
  .check:hover { background: #fffffff0; border-style: solid; }
  .check:has(input:checked) { border-style: solid; background: #ffffffc0; }
  .check:has(input:focus-visible) { outline: 2.5px solid var(--focus); outline-offset: 2px; }
  .row { margin-top: 1rem; }
  .hint { color: var(--muted); font-size: .9rem; }

  .next { position: relative; margin: 2.2rem -.6rem 0; padding: 1.6rem 1.8rem 1.8rem; background: var(--c-white) var(--grain); box-shadow: 0 2px 6px #0002, 0 14px 24px -16px #0006; transform: rotate(-.4deg);
          border-top: 2px dashed #16625b66; }
  .next::before { content: "Clearance slip · tear off and keep"; position: absolute; left: 1.8rem; top: -.75rem; font: 700 .66rem/1 var(--caps); letter-spacing: .18em; text-transform: uppercase; color: var(--form); background: var(--c-white); padding: .2rem .45rem; }
  .next h2 { margin-top: .2rem; }
  .next p { max-width: 34rem; }
  .ok { position: absolute; right: 1.6rem; top: 1.2rem; }
  @media (max-width: 760px) { .status-row { grid-template-columns: 1fr; } }
  @media (max-width: 640px) {
    .step { grid-template-columns: 1fr; gap: .6rem; padding-top: 2.2rem; }
    .n { flex-direction: row; gap: .4rem; width: auto; height: auto; padding: .3rem .6rem; font-size: 1.6rem; justify-self: start; }
    .n small { margin: 0; }
    .step h2 { padding-right: 0; font-size: 1.6rem; }
    .stamped { top: -3rem; }
    .ok { position: static; display: block; margin-bottom: .6rem; }
  }
</style>
