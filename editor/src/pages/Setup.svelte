<script lang="ts">
  import { app, saveSetup, setIndex, saveHandle } from '../lib/state.svelte.ts';
  import DocHead from '../components/DocHead.svelte';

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
  <DocHead no="02" label="Set up" />
  <h1>Set up</h1>
  <p class="lead">Four steps, about ten minutes, once. After that you only need this website.</p>

  <div class="status-row">
    <div class="meter">
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="4" aria-valuenow={done}>
        {#each [0, 1, 2, 3] as k}<i class:full={steps[k]}></i>{/each}
      </div>
      <p class="muted" class:all={done === 4}>{done === 4 ? 'All done. You’re ready to write.' : `${done} of 4 done`}</p>
    </div>
    <div class="os">
      <span>My computer runs:</span>
      <div class="seg" role="group" aria-label="My computer runs">
        <button class:sel={os === 'windows'} aria-pressed={os === 'windows'} onclick={() => { app.setup.os = 'windows'; saveSetup(); }}>Windows</button>
        <button class:sel={os === 'linux'} aria-pressed={os === 'linux'} onclick={() => { app.setup.os = 'linux'; saveSetup(); }}>Linux or Steam Deck</button>
      </div>
    </div>
  </div>

  <div class="steps">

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
        <label class="btn" class:primary={!hasFS && !app.index}>Choose game-index.json…<input type="file" accept=".json,application/json" class="vh" onchange={pickFile} /></label>
      </div>
      {#if hasFS}<p class="hint">With the folder, the editor can also save your mod straight into the game later.</p>{/if}
      {#if os === 'linux'}<p class="hint">Can’t see the <code>.local</code> folder in the file window? Press <kbd>Ctrl</kbd>+<kbd>H</kbd> to show hidden folders, or <kbd>Ctrl</kbd>+<kbd>L</kbd> and paste the path.</p>{/if}
      {#if err}<div class="callout bad">{err}</div>{/if}
    </div>
  </section>

  </div>

  {#if app.index}
    <div class="next card">
      <h2>You’re ready</h2>
      <p>Start with the lessons. The first two take about ten minutes and end with a conversation you can play.</p>
      <div class="row"><a class="btn primary big" href="#/learn/basics">Start the first lesson</a><a class="btn big" href="#/write">Go straight to writing</a></div>
    </div>
  {/if}
</div>

<style>
  .status-row { display: flex; justify-content: space-between; align-items: flex-end; gap: 1.2rem 2rem; flex-wrap: wrap; margin: 1.6rem 0 1.4rem; padding: 1rem 1.2rem;
                background: var(--sheet-3); border: 1px solid var(--line); border-radius: 12px; }
  .meter { flex: 1; min-width: 14rem; }
  .progress { display: grid; grid-template-columns: repeat(4, 1fr); gap: .35rem; }
  .progress i { height: 7px; border-radius: 99px; background: #ddd0b6; box-shadow: inset 0 1px 1px #3a2a1420; position: relative; overflow: hidden; }
  .progress i::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, #3d8a5a, var(--good)); transform: scaleX(0); transform-origin: left; transition: transform .5s var(--ease); }
  .progress i.full::after { transform: scaleX(1); }
  .meter p { margin: .45rem 0 0; font-family: var(--mono); font-size: .74rem; letter-spacing: .08em; text-transform: uppercase; }
  .meter p.all { color: var(--good); font-weight: 600; }
  .os { display: flex; align-items: center; gap: .7rem; flex-wrap: wrap; }
  .os > span { font-size: .9rem; font-weight: 600; color: var(--ink-2); }
  .seg { display: inline-flex; padding: 3px; gap: 3px; background: #e2d6be; border-radius: 10px; box-shadow: inset 0 1px 2px #3a2a1426; }
  .seg button { border: none; background: transparent; box-shadow: none; padding: .42rem .9rem; font-size: .88rem; color: var(--ink-2); border-radius: 7px; }
  .seg button:hover:not(.sel) { background: #ffffff70; transform: none; box-shadow: none; }
  .seg button.sel { background: linear-gradient(#2a3039, #171b21); color: var(--brass-2); box-shadow: 0 2px 6px -2px #0008; }

  .steps { position: relative; }
  .step { position: relative; display: grid; grid-template-columns: 3rem 1fr; gap: 1.2rem; padding: 1.4rem 0 1.8rem; }
  .step:not(:last-child)::before { content: ""; position: absolute; left: 1.45rem; top: 4.4rem; bottom: -.2rem; width: 2px; background: repeating-linear-gradient(#cdbd9c 0 6px, transparent 6px 11px); }
  .step.done:not(:last-child)::before { background: linear-gradient(var(--good), #7fae8d); }
  .n { position: relative; z-index: 1; width: 3rem; height: 3rem; border-radius: 50%; display: grid; place-items: center; font-family: var(--display); font-weight: 600; font-size: 1.3rem;
       background: var(--sheet); border: 2px solid var(--line-2); color: var(--muted); transition: background-color .3s, border-color .3s, color .3s, transform .3s var(--ease); }
  .now .n { border-color: var(--red); color: var(--red); box-shadow: 0 0 0 5px #9a2a1e1c; animation: breathe 2.6s ease-in-out infinite; }
  @keyframes breathe { 50% { box-shadow: 0 0 0 9px #9a2a1e0a; } }
  .done .n { background: radial-gradient(circle at 35% 30%, #46875c, var(--good)); border-color: #1f4f31; color: #fff; transform: rotate(-6deg); }
  .body { min-width: 0; }
  .step h2 { margin: .45rem 0 .5rem; font-size: 1.45rem; transition: color .3s; }
  .done h2 { color: var(--muted); }
  .done .body > p, .done ol { opacity: .78; }
  ol { padding-left: 1.25rem; }
  li { margin: .6rem 0; padding-left: .2rem; }
  li::marker { font-family: var(--display); font-weight: 600; color: var(--red); }
  .check {
    display: inline-flex; gap: .6rem; align-items: center; font-weight: 560; margin-top: .6rem; cursor: pointer; padding: .55rem .95rem .55rem .8rem; border-radius: 10px;
    background: #fffcf5; border: 1px dashed #bfae8c; transition: background-color .2s, border-color .2s, color .2s, box-shadow .2s;
  }
  .check:hover { border-color: var(--good); border-style: solid; box-shadow: 0 4px 12px -6px #2c6a4355; }
  .check:has(input:checked) { background: var(--good-soft); border: 1px solid #a9cfb4; color: var(--good); }
  .check:has(input:checked) input { background: var(--good); border-color: #1f4f31; }
  .check:has(input:focus-visible) { outline: 2.5px solid var(--focus); outline-offset: 2px; }
  .row { margin-top: .9rem; }
  .hint { color: var(--muted); font-size: .9rem; }
  .next { margin-top: 1.6rem; padding: 1.8rem 2rem; background: linear-gradient(135deg, #1c2129, #12151b); border: 1px solid #c9a45c55; color: var(--desk-text); box-shadow: 0 24px 40px -20px #000a; }
  .next h2 { margin-top: 0; color: #f6efe0; }
  .next p { color: #cfc6b3; }
  .next :global(.btn:not(.primary)) { background: #ffffff0a; color: var(--desk-text); border-color: #c9a45c66; box-shadow: none; }
  .next :global(.btn:not(.primary):hover) { background: #c9a45c1f; color: #fff; }
  @media (max-width: 640px) { .step { grid-template-columns: 2.4rem 1fr; gap: .8rem; } .n { width: 2.4rem; height: 2.4rem; font-size: 1.05rem; } .step:not(:last-child)::before { left: 1.15rem; top: 3.6rem; } }
</style>
