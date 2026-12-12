<script lang="ts">
  import { app, saveSetup, setIndex, saveHandle } from '../lib/state.svelte.ts';

  const MELON = 'https://github.com/LavaGang/MelonLoader/releases/download/v0.7.3/MelonLoader.x64.zip';
  const os = $derived(app.setup.os);
  const gameDir = $derived(os === 'windows' ? 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Suzerain' : '~/.local/share/Steam/steamapps/common/Suzerain');
  const sep = $derived(os === 'windows' ? '\\' : '/');
  const steps = $derived([app.setup.melon, app.setup.runtime, app.setup.started, !!app.index]);
  const done = $derived(steps.filter(Boolean).length);
  const current = $derived(steps.findIndex(s => !s));

  function tick(k: 'melon' | 'runtime' | 'started', v: boolean) { app.setup[k] = v; saveSetup(); }
  let err = $state('');
  async function pickFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try { setIndex(JSON.parse(await f.text())); err = ''; tick('started', true); }
    catch (x: any) { err = x instanceof SyntaxError ? 'That file couldn’t be read. Pick game-index.json from the StoryMods folder.' : x.message; }
  }
  const hasFS = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  async function pickFolder() {
    try {
      const dir: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({ id: 'storymods', mode: 'readwrite' });
      const f = await (await dir.getFileHandle('game-index.json')).getFile();
      setIndex(JSON.parse(await f.text()));
      await saveHandle(dir);
      err = ''; tick('started', true);
    } catch (x: any) {
      if (x.name !== 'AbortError') err = 'There is no game-index.json in that folder. Pick the StoryMods folder inside the game folder. If it isn’t there, do step 3 again.';
    }
  }
</script>

<div class="page">
  <h1>Set up</h1>
  <p class="lead">Four steps, about ten minutes, once. After that you only need this website.</p>

  <div class="progress"><div style="width: {done * 25}%"></div></div>
  <p class="muted">{done === 4 ? 'All done. You’re ready to write.' : `${done} of 4 done`}</p>

  <div class="os row">
    <span>My computer runs:</span>
    <button class:sel={os === 'windows'} onclick={() => { app.setup.os = 'windows'; saveSetup(); }}>Windows</button>
    <button class:sel={os === 'linux'} onclick={() => { app.setup.os = 'linux'; saveSetup(); }}>Linux or Steam Deck</button>
  </div>

  <section class="step" class:done={steps[0]} class:now={current === 0}>
    <div class="n">{steps[0] ? '✓' : 1}</div>
    <div class="body">
      <h2>Install MelonLoader</h2>
      <p>MelonLoader is a free, widely used tool that lets games load mods. The Story Kit runs on top of it.</p>
      <ol>
        <li><b>Find the game folder.</b> In Steam, right-click <b>Suzerain</b> → <b>Manage</b> → <b>Browse local files</b>. A folder opens. It is usually:
          <span class="path">{gameDir}</span></li>
        <li><b>Download MelonLoader 0.7.3:</b> <a class="btn small" href={MELON}>MelonLoader.x64.zip</a></li>
        <li><b>Unzip it into the game folder</b>, next to <code>Suzerain.exe</code>. You should now see a <code>MelonLoader</code> folder and a file called <code>version.dll</code> there.</li>
        {#if os === 'linux'}
          <li><b>Tell Steam to use it.</b> In Steam, right-click <b>Suzerain</b> → <b>Properties</b> → <b>General</b>. Under <b>Launch options</b>, paste:
            <span class="path">WINEDLLOVERRIDES="version=n,b" %command%</span></li>
        {/if}
      </ol>
      <label class="check"><input type="checkbox" checked={app.setup.melon} onchange={e => tick('melon', (e.target as HTMLInputElement).checked)} /> I’ve done this</label>
    </div>
  </section>

  <section class="step" class:done={steps[1]} class:now={current === 1}>
    <div class="n">{steps[1] ? '✓' : 2}</div>
    <div class="body">
      <h2>Add the Story Kit runtime</h2>
      <p>The runtime is a small mod that loads your story mods into the game. It changes nothing on its own.</p>
      <ol>
        <li><b>Download it:</b> <a class="btn small primary" href="downloads/ModKit.Runtime.dll" download>ModKit.Runtime.dll</a></li>
        <li><b>Put it in the <code>Mods</code> folder</b> inside the game folder. MelonLoader creates that folder the first time the game starts with it. If it isn’t there yet, create it yourself:
          <span class="path">{gameDir}{sep}Mods{sep}ModKit.Runtime.dll</span></li>
      </ol>
      <label class="check"><input type="checkbox" checked={app.setup.runtime} onchange={e => tick('runtime', (e.target as HTMLInputElement).checked)} /> I’ve done this</label>
    </div>
  </section>

  <section class="step" class:done={steps[2]} class:now={current === 2}>
    <div class="n">{steps[2] ? '✓' : 3}</div>
    <div class="body">
      <h2>Start the game once</h2>
      <p>Start Suzerain from Steam as usual and wait for the main menu. Then you can quit.</p>
      <div class="callout warn"><b>The first start takes longer.</b> A black console window with scrolling text appears, and MelonLoader prepares itself for a few minutes. That’s normal. It only happens the first time, and again after a game update.</div>
      <p>While the game starts, the runtime makes a new folder, <code>StoryMods</code>, in the game folder. Inside it is a file called <code>game-index.json</code>. It lists the characters, places, turns and values of <i>your</i> copy of the game, so this editor can offer them in its lists. It stays on your computer.</p>
      <label class="check"><input type="checkbox" checked={app.setup.started} onchange={e => tick('started', (e.target as HTMLInputElement).checked)} /> I’ve done this, and the StoryMods folder is there</label>
    </div>
  </section>

  <section class="step" class:done={steps[3]} class:now={current === 3}>
    <div class="n">{steps[3] ? '✓' : 4}</div>
    <div class="body">
      <h2>Connect this editor to your game</h2>
      {#if app.index}
        <div class="callout good"><b>Connected.</b> Suzerain {app.index.gameVersion}: {(app.index.entities.CharacterData ?? []).length} characters,
          {(app.index.entities.MapTokenData ?? []).length} map places, {app.index.variables.length.toLocaleString()} game values.</div>
        <p>If you update the game, start it once more and connect again here.</p>
      {:else}
        <p>Give the editor the <code>game-index.json</code> file from step 3:</p>
        <span class="path">{gameDir}{sep}StoryMods{sep}game-index.json</span>
      {/if}
      <div class="row">
        {#if hasFS}<button class="primary" onclick={pickFolder}>Choose the StoryMods folder</button>{/if}
        <label class="btn" class:primary={!hasFS && !app.index}>Choose game-index.json…<input type="file" accept=".json,application/json" hidden onchange={pickFile} /></label>
      </div>
      {#if hasFS}<p class="hint">With the folder, the editor can also save your mod straight into the game later.</p>{/if}
      {#if os === 'linux'}<p class="hint">Can’t see the <code>.local</code> folder in the file window? Press <kbd>Ctrl</kbd>+<kbd>H</kbd> to show hidden folders, or <kbd>Ctrl</kbd>+<kbd>L</kbd> and paste the path.</p>{/if}
      {#if err}<div class="callout bad">{err}</div>{/if}
    </div>
  </section>

  {#if app.index}
    <div class="next card">
      <h2>You’re ready</h2>
      <p>Start with the lessons. The first two take about ten minutes and end with a conversation you can play.</p>
      <div class="row"><a class="btn primary big" href="#/learn/basics">Start the first lesson</a><a class="btn big" href="#/write">Go straight to writing</a></div>
    </div>
  {/if}
</div>

<style>
  .progress { height: 8px; background: var(--line); border-radius: 99px; overflow: hidden; margin-top: 1.2rem; }
  .progress div { height: 100%; background: var(--good); transition: width .3s; }
  .os { margin: 1.2rem 0 1.6rem; }
  .os button.sel { background: var(--ink); color: var(--paper); border-color: var(--ink); }
  .step { display: grid; grid-template-columns: 2.6rem 1fr; gap: 1rem; padding: 1.2rem 0 1.4rem; border-top: 1px solid var(--line); }
  .n { width: 2.4rem; height: 2.4rem; border-radius: 50%; display: grid; place-items: center; font-family: var(--serif); font-weight: 700; font-size: 1.15rem;
       background: var(--sheet); border: 2px solid var(--line-2); color: var(--muted); }
  .now .n { border-color: var(--red); color: var(--red); }
  .done .n { background: var(--good); border-color: var(--good); color: #fff; }
  .step h2 { margin: .2rem 0 .4rem; font-size: 1.35rem; }
  .done h2 { color: var(--muted); }
  ol { padding-left: 1.2rem; }
  li { margin: .55rem 0; }
  li .path { margin-top: .35rem; }
  .check { display: inline-flex; gap: .55rem; align-items: center; font-weight: 500; margin-top: .4rem; cursor: pointer; padding: .45rem .7rem; border-radius: 8px; background: var(--sheet); border: 1px solid var(--line); }
  .hint { color: var(--muted); font-size: .9rem; }
  .next { margin-top: 2rem; }
  .next h2 { margin-top: 0; }
</style>
